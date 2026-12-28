import type { ScaleProtocol } from '../types/pos';

export interface ParsedScaleFrame {
  weight: number; // In kilograms
  isStable: boolean;
  isZero: boolean;
  isTare: boolean;
  unit: 'kg' | 'g';
  isValid: boolean;
  protocol: ScaleProtocol;
  raw: string;
}

export function getDefaultScalePollCommand(protocol: ScaleProtocol): string {
  switch (protocol) {
    case 'ACLAS':
    case 'CAS':
    case 'DIGI':
    case 'DIBAL':
    case 'ISHIDA':
    case 'RONGTA':
    case 'AVERY_BERKEL':
    case 'BAYKON':
    case 'ESIT':
    case 'EPELSA':
    case 'MARQUES':
    case 'T_SCALE':
    case 'JADEVER':
    case 'DATALOGIC':
    case 'HONEYWELL':
    case 'ZEBRA_SCALE':
      return 'W\r\n';
    case 'BIZERBA':
    case 'METTLER_TOLEDO':
      return 'S\r\n';
    case 'OHAUS':
      return 'P\r\n';
    case 'SARTORIUS':
      return '\x1BP\r\n';
    case 'KERN':
      return 'w\r\n';
    default:
      return '';
  }
}

/**
 * Protocol Definitions and Parsers for Commercial RS-232 / USB Serial / Ethernet TCP / BLE Scales
 */
export function parseScaleData(
  rawData: string,
  protocol: ScaleProtocol = 'CAS',
  customRegex?: string,
  customWeightIndex: number = 1
): ParsedScaleFrame {
  const clean = rawData.replace(/[\x00-\x1f]/g, ' ').trim();

  const defaultResult: ParsedScaleFrame = {
    weight: 0,
    isStable: true,
    isZero: true,
    isTare: false,
    unit: 'kg',
    isValid: false,
    protocol,
    raw: rawData,
  };

  if (!clean) return defaultResult;

  const extractNumericWeight = (
    text: string,
    stableResolver: (upper: string) => boolean,
    tareResolver: (upper: string) => boolean,
    resolvedProtocol: ScaleProtocol
  ): ParsedScaleFrame | null => {
    const upper = text.toUpperCase();
    const match = text.match(/([+-]?\d+(?:[.,]\d+)?)\s*(kg|g|lb)?/i);
    if (!match) return null;
    let weight = parseFloat(match[1].replace(',', '.'));
    if (isNaN(weight)) return null;
    const rawUnit = match[2]?.toLowerCase();
    if (rawUnit === 'g') weight = weight / 1000;
    else if (rawUnit === 'lb') weight = weight * 0.45359237;
    return {
      weight: Number(weight.toFixed(3)),
      isStable: stableResolver(upper),
      isZero: Math.abs(weight) < 0.002,
      isTare: tareResolver(upper),
      unit: 'kg',
      isValid: true,
      protocol: resolvedProtocol,
      raw: rawData,
    };
  };

  try {
    switch (protocol) {
      case 'CAS': {
        // Example: ST,GS,+001.450kg or US,GS,+000.000kg
        const res = extractNumericWeight(
          clean,
          (u) => u.startsWith('ST'),
          (u) => u.includes(',NT,'),
          'CAS'
        );
        if (res) return res;
        break;
      }

      case 'TEM': {
        // Example: WN001.450kg or =001.450 or ST,+01.450
        const res = extractNumericWeight(
          clean,
          (u) => !u.includes('US') && !u.includes('?'),
          (u) => u.includes('T') || u.includes('NT'),
          'TEM'
        );
        if (res) return res;
        break;
      }

      case 'DIKOMSAN': {
        // Example: ST,+01.450kg or US,+00.000kg
        const isStable = clean.toUpperCase().includes('ST');
        const match = clean.match(/([+-]?\d+\.\d{2,3})/);
        if (match) {
          const weight = parseFloat(match[1]);
          return {
            weight: Number(weight.toFixed(3)),
            isStable,
            isZero: Math.abs(weight) < 0.002,
            isTare: clean.includes('NT'),
            unit: 'kg',
            isValid: !isNaN(weight),
            protocol: 'DIKOMSAN',
            raw: rawData,
          };
        }
        break;
      }

      case 'DESIS': {
        // Example: (ST, 1.450 kg) or 1.450 kg S
        const res = extractNumericWeight(
          clean,
          (u) => u.includes('ST') || u.endsWith('S'),
          (u) => u.includes('T'),
          'DESIS'
        );
        if (res) return res;
        break;
      }

      case 'METTLER_TOLEDO': {
        // Example: S S 1.450 kg (S=Stable, D=Dynamic/Unstable)
        const parts = clean.split(/\s+/);
        const res = extractNumericWeight(
          clean,
          () => parts[0] === 'S' || clean.toUpperCase().startsWith('S '),
          (u) => u.includes('N') || u.includes('T'),
          'METTLER_TOLEDO'
        );
        if (res) return res;
        break;
      }

      case 'AVERY_BERKEL': {
        // Example: ST 1.450 KG or US 0.000 KG
        const res = extractNumericWeight(
          clean,
          (u) => u.startsWith('ST'),
          (u) => u.includes('NET'),
          'AVERY_BERKEL'
        );
        if (res) return res;
        break;
      }

      case 'ACLAS':
      case 'RONGTA':
      case 'T_SCALE':
      case 'JADEVER': {
        // Aclas LS2X/OS2X, Rongta RLS1000, T-Scale, Jadever ASCII frames
        const res = extractNumericWeight(
          clean,
          (u) =>
            u.startsWith('ST') ||
            u.startsWith('S ') ||
            (!/^(US|UN|U\s|D\s)/.test(u) && !u.includes(',US') && !u.includes('?')),
          (u) => u.includes(',NT') || /\b(NT|NET|TARE)\b/.test(u),
          protocol
        );
        if (res) return res;
        break;
      }

      case 'DIGI':
      case 'ISHIDA': {
        // Digi SM / Teraoka & Ishida Uni: e.g. "ST,GS, 1.450kg", "W=001.450", "S 001.450"
        const res = extractNumericWeight(
          clean,
          (u) => !u.includes('US') && !u.includes('UN') && !u.includes('?'),
          (u) => u.includes('NT') || u.includes('NET') || u.includes('TR='),
          protocol
        );
        if (res) return res;
        break;
      }

      case 'BIZERBA': {
        // Bizerba SC/XC Dialog & SICS frames: e.g. "S S 1.450 kg" or "ST;1.450;kg"
        const res = extractNumericWeight(
          clean,
          (u) => u.startsWith('S ') || u.startsWith('ST') || (!u.startsWith('D ') && !u.includes('US')),
          (u) => u.includes('NET') || u.includes('NT') || u.includes('TARE'),
          'BIZERBA'
        );
        if (res) return res;
        break;
      }

      case 'DIBAL':
      case 'EPELSA':
      case 'MARQUES': {
        // European retail scales (Dibal D-900/Wind, Epelsa, Balanzas Marques)
        const res = extractNumericWeight(
          clean,
          (u) => !u.includes('US') && !u.includes('DYN') && !u.includes('U,'),
          (u) => u.includes('NT') || u.includes('NET') || u.includes('TARA'),
          protocol
        );
        if (res) return res;
        break;
      }

      case 'BAYKON':
      case 'ESIT': {
        // Industrial Turkish scale indicators (Baykon BX / Esit PWI)
        const res = extractNumericWeight(
          clean,
          (u) => u.startsWith('ST') || (!u.includes('US') && !u.includes('OL') && !u.includes('MOT')),
          (u) => u.includes('NT') || u.includes('NET') || u.includes('DARA'),
          protocol
        );
        if (res) return res;
        break;
      }

      case 'OHAUS':
      case 'SARTORIUS':
      case 'KERN': {
        // Precision & Industrial ASCII (Ohaus "  1.450 kg  ", Sartorius SBI "N +   145.00 g", Kern KCP)
        const res = extractNumericWeight(
          clean,
          (u) => !u.includes('?') && !u.includes('US') && !u.includes('DYN'),
          (u) => /\b(N|NET|NT|TARE)\b/.test(u),
          protocol
        );
        if (res) return res;
        break;
      }

      case 'DATALOGIC':
      case 'HONEYWELL':
      case 'ZEBRA_SCALE': {
        // Bi-optic scanner-scale outputs (S11 00145 / ST 1.450 KG / S 1.450 kg)
        const s11 = clean.match(/^S11(\d{4,5})$/i);
        if (s11) {
          const weight = Number((parseInt(s11[1], 10) / 1000).toFixed(3));
          return {
            weight,
            isStable: true,
            isZero: Math.abs(weight) < 0.002,
            isTare: false,
            unit: 'kg',
            isValid: !isNaN(weight),
            protocol,
            raw: rawData,
          };
        }
        const res = extractNumericWeight(
          clean,
          (u) => !u.includes('S14') && !u.includes('US') && !u.includes('MOTION'),
          (u) => u.includes('NET') || u.includes('NT'),
          protocol
        );
        if (res) return res;
        break;
      }

      case 'CUSTOM': {
        if (customRegex) {
          const regex = new RegExp(customRegex, 'i');
          const match = clean.match(regex);
          if (match && match[customWeightIndex]) {
            const weight = parseFloat(match[customWeightIndex]);
            return {
              weight: Number(weight.toFixed(3)),
              isStable: !clean.toLowerCase().includes('us') && !clean.toLowerCase().includes('dyn'),
              isZero: Math.abs(weight) < 0.002,
              isTare: clean.toLowerCase().includes('nt') || clean.toLowerCase().includes('tare'),
              unit: 'kg',
              isValid: !isNaN(weight),
              protocol: 'CUSTOM',
              raw: rawData,
            };
          }
        }
        break;
      }
    }
  } catch (err) {
    console.error('Scale frame parse error:', err);
  }

  // Fallback generic float extractor if specific protocol parser didn't match
  const fallbackMatch = clean.match(/([+-]?\d+\.\d{2,3})/);
  if (fallbackMatch) {
    const weight = parseFloat(fallbackMatch[1]);
    return {
      weight: Number(weight.toFixed(3)),
      isStable: true,
      isZero: Math.abs(weight) < 0.002,
      isTare: false,
      unit: 'kg',
      isValid: !isNaN(weight),
      protocol,
      raw: rawData,
    };
  }

  return defaultResult;
}

/**
 * Generate simulated scale output string matching a given protocol
 */
export function generateMockScaleFrame(
  protocol: ScaleProtocol,
  weight: number,
  isStable: boolean = true,
  isTare: boolean = false
): string {
  const formattedKg = weight >= 0 ? `+${weight.toFixed(3).padStart(7, '0')}` : weight.toFixed(3).padStart(7, '0');
  const stableCas = isStable ? 'ST' : 'US';
  const typeCas = isTare ? 'NT' : 'GS';

  switch (protocol) {
    case 'CAS':
    case 'ACLAS':
    case 'RONGTA':
    case 'BAYKON':
    case 'ESIT':
    case 'T_SCALE':
    case 'JADEVER':
      return `${stableCas},${typeCas},${formattedKg}kg\r\n`;
    case 'TEM':
      return `${isStable ? 'WN' : 'UN'}${weight.toFixed(3)}kg\r\n`;
    case 'DIKOMSAN':
      return `${isStable ? 'ST' : 'US'},${formattedKg}kg\r\n`;
    case 'DESIS':
      return `(${isStable ? 'ST' : 'US'}, ${weight.toFixed(3)} kg)\r\n`;
    case 'METTLER_TOLEDO':
    case 'BIZERBA':
      return `${isStable ? 'S' : 'D'} S ${weight.toFixed(3)} kg\r\n`;
    case 'AVERY_BERKEL':
    case 'DATALOGIC':
    case 'HONEYWELL':
    case 'ZEBRA_SCALE':
      return `${isStable ? 'ST' : 'US'} ${weight.toFixed(3)} KG\r\n`;
    case 'DIGI':
    case 'ISHIDA':
      return `${stableCas},${typeCas},${weight.toFixed(3)}kg\r\n`;
    case 'DIBAL':
    case 'EPELSA':
    case 'MARQUES':
      return `${stableCas};${typeCas};${weight.toFixed(3)} kg\r\n`;
    case 'OHAUS':
    case 'KERN':
      return `${weight.toFixed(3).padStart(8, ' ')} kg ${isStable ? '' : '?'}\r\n`;
    case 'SARTORIUS':
      return `G  ${formattedKg} kg\r\n`;
    case 'CUSTOM':
    default:
      return `WT:${weight.toFixed(3)}KG\r\n`;
  }
}
