import qrcode from 'qrcode-generator';

// Bank codes and BINs from the VietQR bank directory. Use a fixed BIN in the QR payload.
export const vietQrBanks = [
  { name: 'Vietcombank', code: 'VCB', bin: '970436' },
  { name: 'Techcombank', code: 'TCB', bin: '970407' },
  { name: 'MBBank', code: 'MB', bin: '970422' },
  { name: 'ACB', code: 'ACB', bin: '970416' },
  { name: 'BIDV', code: 'BIDV', bin: '970418' },
  { name: 'VietinBank', code: 'ICB', bin: '970415' },
  { name: 'Agribank', code: 'VBA', bin: '970405' },
  { name: 'VPBank', code: 'VPB', bin: '970432' },
  { name: 'TPBank', code: 'TPB', bin: '970423' },
  { name: 'Sacombank', code: 'STB', bin: '970403' },
  { name: 'HDBank', code: 'HDB', bin: '970437' },
  { name: 'VIB', code: 'VIB', bin: '970441' },
  { name: 'OCB', code: 'OCB', bin: '970448' },
  { name: 'SHB', code: 'SHB', bin: '970443' },
  { name: 'MSB', code: 'MSB', bin: '970426' },
  { name: 'LPBank', code: 'LPB', bin: '970449' },
  { name: 'SeABank', code: 'SEAB', bin: '970440' },
  { name: 'Eximbank', code: 'EIB', bin: '970431' },
] as const;

export function findVietQrBank(bankName: string) {
  const value = bankName.toUpperCase().replace(/\s+/g, '');
  return vietQrBanks.find((bank) => bank.bin === value || bank.code === value || bank.name.toUpperCase() === value);
}

export function vietQrAccountNumber(account: string) {
  const number = account.trim().replace(/\s+/g, '');
  return /^[0-9A-Za-z]{1,19}$/.test(number) ? number : null;
}

function field(id: string, value: string) {
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

function crc16(value: string) {
  let crc = 0xffff;
  for (const character of value) {
    crc ^= character.charCodeAt(0) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).padStart(4, '0').toUpperCase();
}

export function vietQrPayload(input: { bankName: string; bankAccount: string; amount: number; memo: string }) {
  const bank = findVietQrBank(input.bankName);
  const account = vietQrAccountNumber(input.bankAccount);
  if (!bank || !account || !Number.isInteger(input.amount) || input.amount <= 0 || input.amount > 9_999_999_999_999
      || !/^[A-Za-z0-9 ]{1,25}$/.test(input.memo)) return null;

  const beneficiary = field('00', bank.bin) + field('01', account);
  const merchant = field('00', 'A000000727') + field('01', beneficiary) + field('02', 'QRIBFTTA');
  const data = field('00', '01') + field('01', '12') + field('38', merchant) + field('53', '704')
    + field('54', String(input.amount)) + field('58', 'VN') + field('62', field('08', input.memo)) + '6304';
  return data + crc16(data);
}

export function vietQrImage(payload: string) {
  const qr = qrcode(0, 'M');
  qr.addData(payload);
  qr.make();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }))}`;
}
