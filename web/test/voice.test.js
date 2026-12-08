// Language naming and pinning, using transcripts copied from real Sarvam realtime output on 2026-11-28.
import test from 'node:test';
import assert from 'node:assert/strict';
import { route, namedLanguage } from '../js/core/intent.js';
import { setup } from './helpers.js';

test('naming a language as Sarvam actually writes it, in auto and pinned modes', () => {
  const said = {
    'Telugu-lo matladu.': 'te', 'Kannadadalli maatanaadi.': 'kn', 'Speak in Telugu.': 'te', 'Kannada.': 'kn',
    'తెలుగులో మాట్లాడు': 'te', 'ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ': 'kn', 'English-లో మాట్లాడు.': 'en', 'English-ನಲ್ಲಿ ಮಾತನಾಡಿ.': 'en',
    'హిందీ.': 'hi', 'इंग्लिश में बोलो': 'en',
  };
  for (const [text, lang] of Object.entries(said)) {
    assert.equal(namedLanguage(text), lang, text);
    assert.equal(route(text).name, 'language', text);
  }
  assert.equal(namedLanguage('is there a telugu label on this strip of tablets'), null);
});

test('dosage questions with a singular tablet word', () => {
  for (const text of ['ಎಷ್ಟು ಮಾತ್ರೆ ತೆಗೆದುಕೊಳ್ಳಬೇಕು?', 'ఎన్ని మాత్ర వేసుకోవాలి?', 'ఎన్ని మాత్రలు వేసుకోవాలి?']) {
    assert.deepEqual(route(text), { name: 'dose', aspect: null }, text);
  }
});

test('a named language is pinned: recognition follows and detection stops switching', async () => {
  const t = setup();
  await t.hear('Telugu.');
  assert.deepEqual(t.speechLanguages, ['te']);
  assert.equal(t.view().lang, 'te');
  await t.hear('यह कौन सी गोली है', { sttLang: 'hi-IN', probability: 0.99 });
  assert.equal(t.said.at(-1).lang, 'te', 'no automatic switch while pinned');
  await t.hear('హిందీ.');
  assert.deepEqual(t.speechLanguages, ['te', 'hi']);
  assert.equal(t.view().lang, 'hi');
});

// The server turns romanised speech into its own script and names the base language (probability 1).
const BASE = (lang) => ({ sttLang: lang, probability: 1 });

test('Confident detection: the session switches and recognition follows the language found', async () => {
  const t = setup();
  await t.hear('यह कौन सी गोली है', { sttLang: 'hi-IN', probability: 0.99 });
  assert.equal(t.view().lang, 'hi');
  assert.deepEqual(t.speechLanguages, ['hi']);
});

test('First Telugu question from the landing screen: reading screen, reply and recognition in Telugu', async () => {
  const t = setup();
  assert.equal(t.view()?.screen ?? '1', '1');
  await t.hear('ఈ మాత్రం ఏంటి?', BASE('te-IN'));
  assert.ok(t.views.some((v) => v.screen === 'reading' && v.lang === 'te'), 'the reading screen is already in Telugu');
  assert.equal(t.said[0].lang, 'te');
  assert.deepEqual(t.speechLanguages, ['te']);
});

test('Telugu mixed with English: switched, and understood as an expiry question', async () => {
  const t = setup();
  await t.hear('ఈ ట్యాబ్లెట్ ఎక్స్పైరీ ఎప్పుడు?', BASE('te-IN'));
  assert.equal(t.said[0].lang, 'te');
  assert.match(t.said[0].text, /^గడువు/);
});

test('Hindi mixed with English: switched, and understood as an expiry question', async () => {
  const t = setup();
  await t.hear('इस टैबलेट की एक्सपायरी कब है', BASE('hi-IN'));
  assert.equal(t.said[0].lang, 'hi');
  assert.match(t.said[0].text, /^एक्सपायरी/);
});

test('Identification unavailable: romanised speech labelled English keeps the current language', async () => {
  const t = setup();
  await t.hear('Ee maatra enti?', { sttLang: 'en-IN', probability: 0 });
  assert.equal(t.view().lang, 'en');
  assert.deepEqual(t.speechLanguages, []);
});

test('Telugu, Hindi and Kannada count questions as written after transliteration', () => {
  for (const text of ['ఇది ఎన్ని టాబ్లెట్స్ ఉన్నాయి', 'कितने tablets बचे हैं', 'ಎಷ್ಟು ಮಾತ್ರೆಗಳು ಉಳಿದಿವೆ']) {
    assert.deepEqual(route(text), { name: 'identify', aspect: 'count' }, text);
  }
});

test('a single word with an added ending still names the language', () => {
  assert.equal(namedLanguage('Kannadaka.'), 'kn'); // real auto-mode transcript of "ಕನ್ನಡ"
  assert.equal(namedLanguage('Telugulu'), 'te');
  assert.equal(namedLanguage('Hindustan Times'), null);
  assert.equal(namedLanguage('engine'), null);
});

test('Registry: 22 languages and English, voiced ones, and the four with reply text', async () => {
  const { REGISTRY, replyLanguage } = await import('../js/core/language.js');
  assert.equal(Object.keys(REGISTRY).length, 23);
  const voiced = 'bn en gu hi kn ml mr od pa ta te'.split(' ');
  assert.deepEqual(Object.keys(REGISTRY).filter((c) => REGISTRY[c].voiced).sort(), voiced);
  assert.deepEqual(Object.keys(REGISTRY).filter((c) => REGISTRY[c].templated).sort(), voiced, 'every voiced language has reply text');
  for (const code of Object.keys(REGISTRY)) assert.equal(replyLanguage(code), REGISTRY[code].voiced && REGISTRY[code].templated ? code : 'hi', code);
});

test('Understood language with no voice: Hindi answers, told once, recognition stays on the language', async () => {
  const t = setup();
  await t.hear('یہ گولی کون سی ہے', BASE('ur-IN'));
  assert.equal(t.view().lang, 'hi');
  assert.deepEqual(t.speechLanguages, ['ur']);
  assert.match(t.said[0].text, /मैं आपकी भाषा समझता हूँ/);
  assert.ok(t.said.every((s) => s.lang === 'hi'));
  const told = t.said.filter((s) => /मैं आपकी भाषा समझता हूँ/.test(s.text)).length;
  await t.hear('یہ گولی کب ختم ہوگی', BASE('ur-IN'));
  assert.equal(t.said.filter((s) => /मैं आपकी भाषा समझता हूँ/.test(s.text)).length, told, 'not told twice');
  assert.deepEqual(t.speechLanguages, ['ur']);
});

test('Tamil, Bengali and Marathi are answered in their own language, with no Hindi notice', async () => {
  for (const [text, code] of [['இந்த மாத்திரை என்ன', 'ta'], ['এই ট্যাবলেটটি কী', 'bn'], ['ही गोळी कोणती आहे', 'mr']]) {
    const t = setup();
    await t.hear(text, BASE(`${code}-IN`));
    assert.equal(t.view().lang, code, code);
    assert.deepEqual(t.speechLanguages, [code]);
    assert.ok(t.said.every((s) => s.lang === code), `${code}: spoken in its own language`);
  }
});

test('Marathi and Hindi share Devanagari: the language name from the server settles it', async () => {
  const { detectLanguage } = await import('../js/core/language.js');
  assert.equal(detectLanguage('ही गोळी कोणती आहे', 'mr-IN', 1).lang, 'mr');
  assert.equal(detectLanguage('यह कौन सी गोली है', 'hi-IN', 1).lang, 'hi');
  assert.equal(detectLanguage('এই ওষুধ কী', 'as-IN', 1).lang, 'as', 'Assamese in Bengali script');
  assert.equal(detectLanguage('এই ওষুধ কী', 'bn-IN', 1).lang, 'bn');
});

test('Emergency, unwell, dose, count and expiry words in the seven added languages', async () => {
  const { route } = await import('../js/core/intent.js');
  const cases = {
    bn: ['আমি শ্বাস নিতে পারছি না', 'আমার বমি হচ্ছে', 'এর ডোজ কত', 'কয়টা বাকি আছে', 'মেয়াদ কবে'],
    gu: ['હું શ્વાસ લઈ શકતો નથી', 'મને ઉલટી થાય છે', 'આનો ડોઝ કેટલો', 'કેટલી બાકી છે', 'એક્સપાયરી ક્યારે'],
    ml: ['എനിക്ക് ശ്വാസം മുട്ടുന്നു', 'എനിക്ക് ഛർദ്ദി ഉണ്ട്', 'ഇതിന്റെ ഡോസ് എത്ര', 'എത്ര ബാക്കി ഉണ്ട്', 'കാലാവധി എപ്പോൾ'],
    mr: ['मला श्वास घेता येत नाही', 'मला उलटी होत आहे', 'याचा डोस किती', 'किती गोळ्या उरल्या', 'एक्स्पायरी कधी'],
    od: ['ମୁଁ ଶ୍ୱାସ ନେଇ ପାରୁନାହିଁ', 'ମୋତେ ବାନ୍ତି ହେଉଛି', 'ଏହାର ଡୋଜ୍ କେତେ', 'କେତୋଟି ବାକି ଅଛି', 'ମିଆଦ କେବେ'],
    pa: ['ਮੈਂ ਸਾਹ ਨਹੀਂ ਲੈ ਸਕਦਾ', 'ਮੈਨੂੰ ਉਲਟੀ ਆ ਰਹੀ ਹੈ', 'ਇਸਦੀ ਖੁਰਾਕ ਕੀ ਹੈ', 'ਕਿੰਨੀਆਂ ਬਚੀਆਂ ਹਨ', 'ਮਿਆਦ ਕਦੋਂ ਹੈ'],
    ta: ['எனக்கு மூச்சு விட முடியவில்லை', 'எனக்கு வாந்தி வருகிறது', 'இதன் டோஸ் என்ன', 'எத்தனை மீதம் உள்ளன', 'காலாவதி எப்போது'],
  };
  const want = [['safety', 'emergency'], ['safety', 'unwell'], ['dose', null], ['identify', 'count'], ['identify', 'expiry']];
  for (const [lang, texts] of Object.entries(cases)) {
    texts.forEach((text, i) => assert.deepEqual(route(text), { name: want[i][0], aspect: want[i][1] }, `${lang}: ${text}`));
  }
});

// Words taken from Wikipedia article titles and Wiktionary entries: joined spellings, heart attack, vertigo, old spellings.
test('Dictionary words: heart attack, joined breath words, vertigo, nausea and the older word for medicine', async () => {
  const { route } = await import('../js/core/intent.js');
  const emergency = ['আমার শ্বাসকষ্ট হচ্ছে', 'আমার হার্ট অ্যাটাক হচ্ছে', 'എനിക്ക് ഹൃദയാഘാതം', 'എനിക്ക് ശ്വാസംമുട്ട്', 'मला हृदयाघात झाला',
    'ମୋର ମୂର୍ଚ୍ଛା ଲାଗୁଛି', 'ਮੈਨੂੰ ਦਿਲ ਦਾ ਦੌਰਾ ਪੈ ਰਿਹਾ ਹੈ', 'எனக்கு மாரடைப்பு', 'எனக்கு மூச்சுவிட முடியவில்லை', 'મને હાર્ટ એટેક આવ્યો'];
  for (const text of emergency) assert.deepEqual(route(text), { name: 'safety', aspect: 'emergency' }, text);
  const unwell = ['আমার বমিভাব হচ্ছে', 'എനിക്ക് തലചുറ്റൽ', 'ମୋର ମୁଣ୍ଡବୁଲା ହେଉଛି', 'ਮੈਨੂੰ ਕਚਿਆਣ ਹੋ ਰਹੀ ਹੈ', 'ਮੈਨੂੰ ਕੈ ਆ ਰਹੀ ਹੈ'];
  for (const text of unwell) assert.deepEqual(route(text), { name: 'safety', aspect: 'unwell' }, text);
  assert.notEqual(route('এই ঔষধ কী').name, 'unknown', 'older Bengali spelling of medicine');
  assert.notEqual(route('ഈ ഔഷധം എന്താണ്').name, 'unknown', 'Malayalam word for medicine');
});

test('The Hindi notice shares one voice request with the answer; an emergency answer goes out without it', async () => {
  const t = setup();
  await t.hear('یہ گولی کون سی ہے', BASE('ur-IN'));
  const first = t.said.filter((s) => /मैं आपकी भाषा समझता हूँ/.test(s.text));
  assert.equal(first.length, 1);
  assert.ok(first[0].text.replace(/मैं आपकी भाषा समझता हूँ[^।]*।/, '').trim().length > 0, 'the answer is in the same request as the notice');

  const e = setup();
  await e.hear('I can not breathe please help', BASE('ur-IN'));
  assert.doesNotMatch(e.said[0].text, /मैं आपकी भाषा समझता हूँ/, 'nothing in front of an emergency');
  await e.hear('یہ گولی کون سی ہے', BASE('ur-IN'));
  assert.equal(e.said.filter((s) => /मैं आपकी भाषा समझता हूँ/.test(s.text)).length, 1, 'told with the next answer');
});

test('Naming a language with no voice: recognition follows, replies are Hindi', async () => {
  const t = setup();
  assert.equal(namedLanguage('Urdu.'), 'ur');
  await t.hear('Urdu.');
  assert.equal(t.view().lang, 'hi');
  assert.deepEqual(t.speechLanguages, ['ur']);
  assert.match(t.said.at(-1).text, /मैं आपकी भाषा समझता हूँ/);
});
