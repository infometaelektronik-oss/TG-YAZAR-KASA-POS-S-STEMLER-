import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEan13CheckDigit,
  isValidEan13,
  parseScaleBarcode,
  parseBarcodeInput,
} from './barcodeParser';
import {
  parseScaleData,
  generateMockScaleFrame,
} from './scaleProtocolParser';
import {
  calculateItemTotal,
  calculateCart,
  calculateChangeDue,
  generateZReport,
} from './posCalculations';
import { CartItem, Sale } from '../types/pos';

test('EAN-13 Check Digit Calculation', () => {
  // Test known valid EAN-13 barcodes
  // 8690504011231 -> check digit should match 1
  const check = calculateEan13CheckDigit('869050401123');
  assert.equal(check, 1);

  // 2700105014503 -> check digit 3
  const scaleCheck = calculateEan13CheckDigit('270010501450');
  assert.equal(scaleCheck, 3);

  assert.equal(isValidEan13('2700105014503'), true);
  assert.equal(isValidEan13('2700105014509'), false); // Wrong check digit
});

test('Scale Barcode Parsing (EAN-13 prefix 27 & 28)', () => {
  // 27 = Weight barcode (PLU 105, 1.450 kg)
  const weightBarcode = '2700105014503';
  const parsedWeight = parseScaleBarcode(weightBarcode);
  assert.ok(parsedWeight);
  assert.equal(parsedWeight.isScaleBarcode, true);
  assert.equal(parsedWeight.prefix, '27');
  assert.equal(parsedWeight.pluCode, '105');
  assert.equal(parsedWeight.type, 'weight');
  assert.equal(parsedWeight.value, 1.45);

  // 28 = Price barcode (PLU 240, 65.50 TL)
  const priceBarcode = '2800240065508';
  const parsedPrice = parseScaleBarcode(priceBarcode);
  assert.ok(parsedPrice);
  assert.equal(parsedPrice.prefix, '28');
  assert.equal(parsedPrice.pluCode, '240');
  assert.equal(parsedPrice.type, 'price');
  assert.equal(parsedPrice.value, 65.5);

  // Non-scale barcode should return null
  assert.equal(parseScaleBarcode('8690504011234'), null);

  // Universal parser result
  const res = parseBarcodeInput('2700105014503');
  assert.equal(res.isScaleBarcode, true);
  assert.equal(res.lookupCode, '105');
  assert.equal(res.scaleData?.value, 1.45);
});

test('RS-232 Scale Protocol Parsing', () => {
  // CAS Protocol: ST,GS,+001.450kg
  const casFrame = 'ST,GS,+001.450kg\r\n';
  const casResult = parseScaleData(casFrame, 'CAS');
  assert.equal(casResult.isValid, true);
  assert.equal(casResult.weight, 1.45);
  assert.equal(casResult.isStable, true);
  assert.equal(casResult.isTare, false);

  // CAS Unstable & Tare: US,NT,+000.825kg
  const casUnstable = 'US,NT,+000.825kg\r\n';
  const casUnstableRes = parseScaleData(casUnstable, 'CAS');
  assert.equal(casUnstableRes.weight, 0.825);
  assert.equal(casUnstableRes.isStable, false);
  assert.equal(casUnstableRes.isTare, true);

  // TEM Protocol: WN002.350kg
  const temRes = parseScaleData('WN002.350kg\r\n', 'TEM');
  assert.equal(temRes.weight, 2.35);
  assert.equal(temRes.isStable, true);

  // DIKOMSAN Protocol: ST,+01.200kg
  const dikomsanRes = parseScaleData('ST,+01.200kg\r\n', 'DIKOMSAN');
  assert.equal(dikomsanRes.weight, 1.2);
  assert.equal(dikomsanRes.isStable, true);

  // ACLAS Ethernet Protocol: ST,GS,+002.750kg / US,NT,+001.100kg
  const aclasRes = parseScaleData('ST,GS,+002.750kg\r\n', 'ACLAS');
  assert.equal(aclasRes.isValid, true);
  assert.equal(aclasRes.weight, 2.75);
  assert.equal(aclasRes.isStable, true);
  assert.equal(aclasRes.isTare, false);

  const aclasUnstableTare = parseScaleData('US,NT,+001.100kg\r\n', 'ACLAS');
  assert.equal(aclasUnstableTare.isValid, true);
  assert.equal(aclasUnstableTare.weight, 1.1);
  assert.equal(aclasUnstableTare.isStable, false);
  assert.equal(aclasUnstableTare.isTare, true);

  // Custom regex parsing
  const customFrame = 'SCALE_RAW:WEIGHT=3.450KG;STABLE=1';
  const customRes = parseScaleData(customFrame, 'CUSTOM', 'WEIGHT=([0-9.]+)', 1);
  assert.equal(customRes.isValid, true);
  assert.equal(customRes.weight, 3.45);

  // Frame generator
  const generated = generateMockScaleFrame('CAS', 1.5, true);
  assert.ok(generated.includes('ST,GS,+001.500kg'));
  const generatedAclas = generateMockScaleFrame('ACLAS', 2.45, true);
  assert.ok(generatedAclas.includes('ST,GS,+002.450kg'));
});

test('Cart Calculations and VAT Breakdown', () => {
  assert.equal(calculateItemTotal(50, 2, 0), 100);
  assert.equal(calculateItemTotal(100, 1, 10), 90); // 10% discount

  const sampleItems: CartItem[] = [
    {
      id: '1',
      productId: 'p1',
      barcode: '8690001',
      name: 'Ekmek',
      unit: 'piece',
      unitPrice: 10,
      quantity: 3,
      vatRate: 1, // 1% VAT
      discountPercent: 0,
      total: 30,
    },
    {
      id: '2',
      productId: 'p2',
      barcode: '8690002',
      name: 'Domates',
      unit: 'kg',
      unitPrice: 40,
      quantity: 1.5,
      vatRate: 10, // 10% VAT
      discountPercent: 10, // 10% discount = 60 * 0.9 = 54
      total: 54,
    },
  ];

  const cartRes = calculateCart(sampleItems);
  assert.equal(cartRes.grandTotal, 84); // 30 + 54
  assert.equal(cartRes.discountTotal, 6); // 60 - 54 = 6
  assert.ok(cartRes.vatTotal > 0);
  assert.ok(cartRes.vatBreakdown.some((v) => v.rate === 1));
  assert.ok(cartRes.vatBreakdown.some((v) => v.rate === 10));
});

test('Change Due & Split Payment Calculations', () => {
  // Cash exact payment
  const exact = calculateChangeDue(150, [{ method: 'cash', amount: 150 }]);
  assert.equal(exact.isFullyPaid, true);
  assert.equal(exact.changeDue, 0);

  // Cash overpayment
  const over = calculateChangeDue(135.5, [{ method: 'cash', amount: 200 }]);
  assert.equal(over.isFullyPaid, true);
  assert.equal(over.changeDue, 64.5);

  // Split payment: 100 Cash + 50 Card for 150 Total
  const split = calculateChangeDue(150, [
    { method: 'cash', amount: 100 },
    { method: 'card', amount: 50 },
  ]);
  assert.equal(split.isFullyPaid, true);
  assert.equal(split.remainingDue, 0);

  // Underpaid
  const under = calculateChangeDue(200, [{ method: 'cash', amount: 150 }]);
  assert.equal(under.isFullyPaid, false);
  assert.equal(under.remainingDue, 50);
});

test('End-of-Day Z-Report Aggregation', () => {
  const sales: Sale[] = [
    {
      id: 's1',
      receiptNo: 'RCP-001',
      timestamp: 1000,
      items: [],
      subtotal: 100,
      vatTotal: 10,
      vatBreakdown: [{ rate: 10, base: 100, tax: 10 }],
      discountTotal: 0,
      grandTotal: 110,
      tendered: [{ method: 'cash', amount: 110 }],
      changeDue: 0,
      cashier: 'Kasiyer 1',
      status: 'completed',
    },
    {
      id: 's2',
      receiptNo: 'RCP-002',
      timestamp: 2000,
      items: [],
      subtotal: 200,
      vatTotal: 20,
      vatBreakdown: [{ rate: 10, base: 200, tax: 20 }],
      discountTotal: 10,
      grandTotal: 210,
      tendered: [{ method: 'card', amount: 210 }],
      changeDue: 0,
      cashier: 'Kasiyer 1',
      status: 'completed',
    },
    {
      id: 's3',
      receiptNo: 'RCP-003',
      timestamp: 3000,
      items: [],
      subtotal: 50,
      vatTotal: 5,
      vatBreakdown: [{ rate: 10, base: 50, tax: 5 }],
      discountTotal: 0,
      grandTotal: 55,
      tendered: [{ method: 'cash', amount: 55 }],
      changeDue: 0,
      cashier: 'Kasiyer 1',
      status: 'void', // Cancelled sale
    },
  ];

  const z = generateZReport(sales, 1, 0, 5000, 110, 'Kasiyer 1');
  assert.equal(z.totalSalesCount, 2);
  assert.equal(z.netSales, 320); // 110 + 210
  assert.equal(z.cashTotal, 110);
  assert.equal(z.cardTotal, 210);
  assert.equal(z.cancelledCount, 1);
  assert.equal(z.cancelledTotal, 55);
  assert.equal(z.cashInDrawerExpected, 110);
  assert.equal(z.discrepancy, 0); // Counted 110 vs Expected 110
});
