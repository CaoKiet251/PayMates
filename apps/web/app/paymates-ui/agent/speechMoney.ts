const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const groups = ['', 'ngàn', 'triệu', 'tỷ', 'ngàn tỷ', 'triệu tỷ'];
const scaleDigits: Record<string, number> = { k: 3, ngàn: 3, nghìn: 3, triệu: 6, tỷ: 9, tỉ: 9 };

const money = /(?<![\p{L}\p{N}.,/+−-])([+−-]?)(\d+(?:[., \u00a0\u202f]\d+)*)(?:[^\S\r\n]*(k|ngàn|nghìn|triệu|tỷ|tỉ))?[^\S\r\n]*(?:việt nam đồng|đồng việt nam|vn[đd]|₫|đồng(?!\s+(?:nghiệp|đội|hồ|chí|bào|xu|bạc|minh|hương)(?!\p{L}))|đ)(?![\p{L}\p{N}])/giu;
const groupedAmount = /^\d{1,3}([., \u00a0\u202f])\d{3}(?:\1\d{3})*$/;

function readGroup(value: number, readHundreds: boolean) {
  const hundreds = Math.floor(value / 100);
  const tens = Math.floor(value / 10) % 10;
  const ones = value % 10;
  const words = [];
  if (hundreds || readHundreds) words.push(digits[hundreds], 'trăm');
  if (tens > 1) words.push(digits[tens], 'mươi');
  if (tens === 1) words.push('mười');
  if (!tens && ones && words.length) words.push('lẻ');
  if (ones) words.push(ones === 1 && tens > 1 ? 'mốt' : ones === 5 && tens ? 'lăm' : digits[ones]);
  return words.join(' ');
}

export function formatVndForSpeech(text: string) {
  return text.replace(money, (match, sign: string, raw: string, scale?: string) => {
    const places = scale ? scaleDigits[scale.toLowerCase()] : 0;
    const value = groupedAmount.test(raw) && !(scale && raw.includes(',')) ? raw.replace(/\D/g, '') : raw;
    const amount = /^(\d+)(?:[,.](\d+))?$/.exec(value);
    const fraction = amount?.[2] ?? '';
    if (!amount || /[1-9]/.test(fraction.slice(places))) return match;

    const integer = Number(amount[1] + fraction.slice(0, places).padEnd(places, '0'));
    if (!Number.isSafeInteger(integer)) return match;
    if (integer === 0) return 'không đồng';

    const words: string[] = [];
    for (let remaining = integer, group = 0; remaining; remaining = Math.floor(remaining / 1000), group++) {
      const part = remaining % 1000;
      if (part) words.unshift(`${readGroup(part, remaining >= 1000)} ${groups[group]}`.trimEnd());
    }
    if (sign === '−' || sign === '-') words.unshift('âm');
    if (sign === '+') words.unshift('dương');
    return `${words.join(' ')} đồng`;
  });
}
