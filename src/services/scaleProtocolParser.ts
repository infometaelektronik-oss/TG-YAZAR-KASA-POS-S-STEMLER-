import { ScaleProtocol } from '../types/pos';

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

/**
 * Protocol Definitions and Parsers for Commercial RS-232 / USB Serial Scales
 */
export function parseScaleData(
  rawData: string,
  protocol: ScaleProtocol = 'CAS',
  customRegex?: string,
  customWeightIndex: number = 1
): ParsedScaleFrame {
  const clean = rawData.replace(/[\r\n]/g, '').trim();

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

  try {
    switch (protocol) {
      case 'CAS': {
        // Example: ST,GS,+001.450kg or US,GS,+000.000kg
        // ST = Stable, US = Unstable, GS = Gross, NT = Net
        const isStable = clean.startsWith('ST');
        const isTare = clean.includes(',NT,');
        const match = clean.match(/([+-]?\d+\.?\d*)\s*(kg|g)?/i);
        if (match) {
          let weight = parseFloat(match[1]);
          const unit = (match[2]?.toLowerCase() === 'g' ? 'g' : 'kg') as 'kg' | 'g';
          if (unit === 'g') weight = weight / 1000;
          return {
            weight: Number(weight.toFixed(3)),
            isStable,
            isZero: Math.abs(weight) < 0.002,
            isTare,
            unit: 'kg',
            isValid: !isNaN(weight),
            protocol: 'CAS',
            raw: rawData,
          };
        }
        break;
      }

      case 'TEM': {
        // Example: WN001.450kg or =001.450 or ST,+01.450
        const isStable = !clean.includes('US') && !clean.includes('?');
        const match = clean.match(/([+-]?\d+\.?\d*)/);
        if (match) {
          const weight = parseFloat(match[1]);
          return {
            weight: Number(weight.toFixed(3)),
            isStable,
            isZero: Math.abs(weight) < 0.002,
            isTare: clean.includes('T') || clean.includes('NT'),
            unit: 'kg',
            isValid: !isNaN(weight),
            protocol: 'TEM',
            raw: rawData,
          };
        }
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
        const isStable = clean.includes('ST') || clean.endsWith('S');
        const match = clean.match(/([+-]?\d+\.?\d*)\s*(kg|g)?/i);
        if (match) {
          let weight = parseFloat(match[1]);
          const unit = (match[2]?.toLowerCase() === 'g' ? 'g' : 'kg') as 'kg' | 'g';
          if (unit === 'g') weight = weight / 1000;
          return {
            weight: Number(weight.toFixed(3)),
            isStable,
            isZero: Math.abs(weight) < 0.002,
            isTare: clean.includes('T'),
            unit: 'kg',
            isValid: !isNaN(weight),
            protocol: 'DESIS',
            raw: rawData,
          };
        }
        break;
      }

      case 'METTLER_TOLEDO': {
        // Example: S S 1.450 kg (S=Stable, D=Dynamic/Unstable)
        const parts = clean.split(/\s+/);
        const isStable = parts[0] === 'S';
        const match = clean.match(/([+-]?\d+\.?\d*)\s*(kg|g)?/i);
        if (match) {
          let weight = parseFloat(match[1]);
          const unit = (match[2]?.toLowerCase() === 'g' ? 'g' : 'kg') as 'kg' | 'g';
          if (unit === 'g') weight = weight / 1000;
          return {
            weight: Number(weight.toFixed(3)),
            isStable,
            isZero: Math.abs(weight) < 0.002,
            isTare: clean.includes('N') || clean.includes('T'),
            unit: 'kg',
            isValid: !isNaN(weight),
            protocol: 'METTLER_TOLEDO',
            raw: rawData,
          };
        }
        break;
      }

      case 'AVERY_BERKEL': {
        // Example: ST 1.450 KG or US 0.000 KG
        const isStable = clean.startsWith('ST');
        const match = clean.match(/([+-]?\d+\.?\d*)/);
        if (match) {
          const weight = parseFloat(match[1]);
          return {
            weight: Number(weight.toFixed(3)),
            isStable,
            isZero: Math.abs(weight) < 0.002,
            isTare: clean.includes('NET'),
            unit: 'kg',
            isValid: !isNaN(weight),
            protocol: 'AVERY_BERKEL',
            raw: rawData,
          };
        }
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
      return `${stableCas},${typeCas},${formattedKg}kg\r\n`;
    case 'TEM':
      return `${isStable ? 'WN' : 'UN'}${weight.toFixed(3)}kg\r\n`;
    case 'DIKOMSAN':
      return `${isStable ? 'ST' : 'US'},${formattedKg}kg\r\n`;
    case 'DESIS':
      return `(${isStable ? 'ST' : 'US'}, ${weight.toFixed(3)} kg)\r\n`;
    case 'METTLER_TOLEDO':
      return `${isStable ? 'S' : 'D'} S ${weight.toFixed(3)} kg\r\n`;
    case 'AVERY_BERKEL':
      return `${isStable ? 'ST' : 'US'} ${weight.toFixed(3)} KG\r\n`;
    case 'CUSTOM':
    default:
      return `WT:${weight.toFixed(3)}KG\r\n`;
  }
}
