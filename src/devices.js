// User-agent profiles used when "clicking" a link.
export const DEVICES = [
  {
    id: 'android',
    label: 'Android',
    platform: 'android',
    ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.135 Mobile Safari/537.36',
  },
  {
    id: 'iphone',
    label: 'iPhone',
    platform: 'ios',
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'ipad',
    label: 'iPad',
    platform: 'ios',
    ua: 'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'desktop',
    label: 'Desktop',
    platform: 'desktop',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    id: 'windows-phone',
    label: 'Windows Phone',
    platform: 'windows-phone',
    ua: 'Mozilla/5.0 (Windows Phone 10.0; Android 6.0.1; Microsoft; Lumia 950) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/52.0.2743.116 Mobile Safari/537.36 Edge/15.15063',
  },
  {
    id: 'blackberry',
    label: 'Blackberry',
    platform: 'blackberry',
    ua: 'Mozilla/5.0 (BB10; Touch) AppleWebKit/537.35+ (KHTML, like Gecko) Version/10.3.3.2205 Mobile Safari/537.35+',
  },
];

export const deviceById = (id) => DEVICES.find((d) => d.id === id) || DEVICES[0];

export const COUNTRIES = [
  'US','GB','CA','AU','NZ','IE','DE','FR','IT','ES','PT','NL','BE','CH','AT','SE','NO','DK','FI','PL',
  'CZ','RO','HU','GR','TR','UA','RU','IL','AE','SA','QA','KW','EG','MA','NG','KE','ZA','IN','PK','BD',
  'LK','NP','ID','MY','SG','TH','VN','PH','JP','KR','CN','HK','TW','BR','MX','AR','CL','CO','PE','EC',
];

// Rough Accept-Language per country so geo-aware pages behave like a local visitor.
const LANG = {
  US: 'en-US', GB: 'en-GB', CA: 'en-CA', AU: 'en-AU', NZ: 'en-NZ', IE: 'en-IE', IN: 'en-IN', SG: 'en-SG',
  ZA: 'en-ZA', NG: 'en-NG', KE: 'en-KE', PH: 'en-PH', PK: 'en-PK', DE: 'de-DE', AT: 'de-AT', CH: 'de-CH',
  FR: 'fr-FR', BE: 'fr-BE', IT: 'it-IT', ES: 'es-ES', MX: 'es-MX', AR: 'es-AR', CL: 'es-CL', CO: 'es-CO',
  PE: 'es-PE', EC: 'es-EC', PT: 'pt-PT', BR: 'pt-BR', NL: 'nl-NL', SE: 'sv-SE', NO: 'nb-NO', DK: 'da-DK',
  FI: 'fi-FI', PL: 'pl-PL', CZ: 'cs-CZ', RO: 'ro-RO', HU: 'hu-HU', GR: 'el-GR', TR: 'tr-TR', UA: 'uk-UA',
  RU: 'ru-RU', IL: 'he-IL', AE: 'ar-AE', SA: 'ar-SA', QA: 'ar-QA', KW: 'ar-KW', EG: 'ar-EG', MA: 'ar-MA',
  BD: 'bn-BD', LK: 'si-LK', NP: 'ne-NP', ID: 'id-ID', MY: 'ms-MY', TH: 'th-TH', VN: 'vi-VN', JP: 'ja-JP',
  KR: 'ko-KR', CN: 'zh-CN', HK: 'zh-HK', TW: 'zh-TW',
};

export function acceptLanguage(country) {
  const tag = LANG[country] || 'en-US';
  const base = tag.split('-')[0];
  return base === 'en' ? `${tag},en;q=0.9` : `${tag},${base};q=0.9,en;q=0.7`;
}
