import qrcode from 'qrcode-generator';

export { findVietQrBank, vietQrAccountNumber, vietQrBanks, vietQrMemo, vietQrPayload } from '@paymates/vietqr';

export function vietQrImage(payload: string) {
  const qr = qrcode(0, 'M');
  qr.addData(payload);
  qr.make();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }))}`;
}
