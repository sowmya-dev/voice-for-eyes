// The languages with reply text: English, Hindi, Telugu and Kannada, and the seven Bulbul voices added after them
// (Bengali, Gujarati, Malayalam, Marathi, Odia, Punjabi, Tamil), whose text is not reviewed by native speakers.
export const LANGUAGES = {
  en: { bcp47: 'en-IN', names: ['english', 'अंग्रेज़ी', 'अंग्रेजी', 'इंग्लिश', 'ఇంగ్లీష్', 'ఇంగ్లీషు', 'ಇಂಗ್ಲಿಷ್', 'ಇಂಗ್ಲೀಷ್'] },
  hi: { bcp47: 'hi-IN', names: ['hindi', 'हिंदी', 'हिन्दी', 'హిందీ', 'ಹಿಂದಿ'], script: /\p{Script=Devanagari}/u },
  te: { bcp47: 'te-IN', names: ['telugu', 'telugulo', 'తెలుగు', 'తెలుగులో', 'तेलुगु', 'ತೆಲುಗು'], script: /\p{Script=Telugu}/u },
  kn: { bcp47: 'kn-IN', names: ['kannada', 'kannadadalli', 'ಕನ್ನಡ', 'ಕನ್ನಡದಲ್ಲಿ', 'कन्नड़', 'కన్నడ'], script: /\p{Script=Kannada}/u },
  bn: { bcp47: 'bn-IN', names: ['bengali', 'bangla', 'বাংলা'], script: /\p{Script=Bengali}/u },
  gu: { bcp47: 'gu-IN', names: ['gujarati', 'ગુજરાતી'], script: /\p{Script=Gujarati}/u },
  ml: { bcp47: 'ml-IN', names: ['malayalam', 'മലയാളം'], script: /\p{Script=Malayalam}/u },
  mr: { bcp47: 'mr-IN', names: ['marathi', 'मराठी'], script: /\p{Script=Devanagari}/u }, // shares Devanagari with Hindi: the server's language name decides
  od: { bcp47: 'od-IN', names: ['odia', 'oriya', 'ଓଡ଼ିଆ'], script: /\p{Script=Oriya}/u },
  pa: { bcp47: 'pa-IN', names: ['punjabi', 'panjabi', 'ਪੰਜਾਬੀ'], script: /\p{Script=Gurmukhi}/u },
  ta: { bcp47: 'ta-IN', names: ['tamil', 'தமிழ்'], script: /\p{Script=Tamil}/u },
};

// Every language the app understands, in three tiers (design decisions 3 and 10): understood (Sarvam speech
// recognition, all of them), voiced (Sarvam bulbul:v3) and templated (LANGUAGES above, which holds the reply text).
// A language is answered in its own words only when voiced AND templated; the rest are answered in Hindi.
// shortcut: names are English and native-script only, without the spellings auto-detection may give; add them from test recordings.
const VOICED = ['en', 'hi', 'te', 'kn', 'bn', 'gu', 'ml', 'mr', 'od', 'pa', 'ta'];
// The twelve scheduled languages Bulbul cannot voice: understood, answered in Hindi.
const OTHER_NAMES = {
  as: ['assamese', 'অসমীয়া'], brx: ['bodo', 'बड़ो'], doi: ['dogri', 'डोगरी'], kok: ['konkani', 'कोंकणी'], ks: ['kashmiri', 'کٲشُر'],
  mai: ['maithili', 'मैथिली'], mni: ['manipuri', 'meitei', 'মৈতৈলোন্'], ne: ['nepali', 'नेपाली'], sa: ['sanskrit', 'संस्कृत'],
  sat: ['santali', 'ᱥᱟᱱᱛᱟᱲᱤ'], sd: ['sindhi', 'سنڌي'], ur: ['urdu', 'اردو'],
};
export const REGISTRY = Object.fromEntries([...Object.keys(LANGUAGES), ...Object.keys(OTHER_NAMES)].map((code) => [code, {
  bcp47: `${code}-IN`, names: LANGUAGES[code]?.names ?? OTHER_NAMES[code], understood: true, voiced: VOICED.includes(code), templated: code in LANGUAGES,
}]));
export const replyLanguage = (code) => (REGISTRY[code]?.voiced && REGISTRY[code].templated ? code : 'hi');

export const CONFIDENT = 0.7; // shortcut: the "confident" threshold is open (R10); set it from test recordings.

// Mixed speech prefers the Indian language: any Indian script in the words decides. Scripts shared by several
// languages (Devanagari, Bengali) are settled by the language name the server found from the words.
export function detectLanguage(text, sttLang, probability) {
  const base = String(sttLang ?? '').split('-')[0];
  const scripts = Object.keys(LANGUAGES).filter((code) => LANGUAGES[code].script?.test(text));
  if (scripts.length) {
    const named = scripts.includes(base) || (!LANGUAGES[base] && REGISTRY[base] && Number(probability) >= CONFIDENT);
    return { lang: named ? base : scripts[0], confident: true };
  }
  if (!REGISTRY[base]) return { lang: null, confident: false };
  return { lang: base, confident: Number(probability) >= CONFIDENT };
}

export function nextLanguage(current, detected, named) {
  if (named) return named;
  return detected.lang && detected.confident ? detected.lang : current;
}
