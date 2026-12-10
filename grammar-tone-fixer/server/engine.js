// Demo engine: a deterministic, offline, rule-based rewriter used when no ANTHROPIC_API_KEY is set.
// It is NOT a canned response - every edit is computed from the text you paste, and every edit is
// recorded as a { type, before, after, reason } change so the UI can explain it.
//
// Pipeline (order matters):
//   1. spelling        typo / missing-apostrophe dictionary
//   2. grammar         subject-verb agreement, a/an, "should of", then/than, repeated words ...
//   3. punctuation     spacing, repeated marks, missing space after commas, intro commas
//   4. tone            mode specific: formal | casual | short (contractions, vocabulary, fillers)
//   5. capitalization  sentence starts, "I", proper nouns, missing final full stop
//   6. silent tidy-up  collapses spaces/blank lines that our own deletions left behind
import { MODES, normalizeChanges } from './schema.js';

export { MODES };

// ---------------------------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------------------------
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Re-applies the capitalisation of `src` to `rep` (word -> Word, WORD -> REPLACEMENT). */
function matchCase(src, rep) {
  if (!rep) return rep;
  if (src.length > 1 && src === src.toUpperCase() && /[A-Z]/.test(src)) return rep.toUpperCase();
  if (/^[A-Z]/.test(src)) return cap(rep);
  return rep;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alt = (words) => words.slice().sort((a, b) => b.length - a.length).map(escapeRe).join('|');
const straight = (s) => s.replace(/[‘’]/g, "'");

/**
 * Applies one regex rule. `build(match, groups, offset, whole)` returns the replacement
 * (or `null` to leave the match alone). Every effective edit is recorded.
 */
function sub(ctx, text, re, build, type, reason) {
  return text.replace(re, (...args) => {
    const m = args[0];
    let idx = args.findIndex((a, i) => i > 0 && typeof a === 'number');
    if (idx < 0) idx = args.length;
    const groups = args.slice(1, idx);
    const offset = args[idx];
    const whole = args[idx + 1];
    let out = build(m, groups, offset, whole);
    if (out == null) return m;
    let before = m.trim();
    let after;
    let labelled = false;
    if (typeof out === 'object') { // { text, before, after } lets a rule choose what the change list shows
      before = out.before; after = out.after; out = out.text; labelled = true;
    } else after = out.trim();
    if (out === m) return m;
    if (labelled || before !== after) {
      const clip = (x) => (x.length > 120 ? x.slice(0, 117) + '...' : x);
      ctx.changes.push({
        type,
        before: clip(before),
        after: clip(after),
        reason: typeof reason === 'function' ? reason(m, out, groups) : reason,
      });
    }
    return out;
  });
}

/** Table-driven phrase replacement. `table` is [[from, to], ...] (from is a regex source). */
function phraseRules(ctx, text, table, type, why, flags = 'gi') {
  const reason = (m, out) => `Replaced "${m.trim()}" with "${out.trim()}"${why ? ` - ${why}` : ''}`;
  for (const [from, to] of table) {
    const re = new RegExp(`\\b(?:${from})\\b`, flags);
    text = sub(ctx, text, re, (m) => matchCase(m, to), type, reason);
  }
  return text;
}

// ---------------------------------------------------------------------------------------------
// 1. spelling
// ---------------------------------------------------------------------------------------------
const TYPOS = {
  teh: 'the', adn: 'and', taht: 'that', wich: 'which', whcih: 'which', thier: 'their',   recieve: 'receive', recieved: 'received', recieving: 'receiving', reciept: 'receipt', definately: 'definitely',
  definitly: 'definitely', seperate: 'separate', seperately: 'separately',
  seperated: 'separated', occured: 'occurred', occurence: 'occurrence', occuring: 'occurring',
  untill: 'until', becuase: 'because', becasue: 'because', beacuse: 'because', alot: 'a lot', adress: 'address',
  adresses: 'addresses', accomodate: 'accommodate', acheive: 'achieve', acheived: 'achieved', apparantly: 'apparently',
  beleive: 'believe', beleived: 'believed', calender: 'calendar', collegue: 'colleague', collegues: 'colleagues',
  comming: 'coming', completly: 'completely', concious: 'conscious', dissapoint: 'disappoint',
  dissapointed: 'disappointed', embarass: 'embarrass', embarassed: 'embarrassed', enviroment: 'environment',
  existance: 'existence', foriegn: 'foreign', freind: 'friend', freinds: 'friends', goverment: 'government',
  grammer: 'grammar', happend: 'happened', immediatly: 'immediately', independant: 'independent',
  knowlege: 'knowledge', libary: 'library', maintainance: 'maintenance', neccessary: 'necessary',
  neccesary: 'necessary', necesary: 'necessary', noticable: 'noticeable', occassion: 'occasion',
  occassionally: 'occasionally', persistant: 'persistent', posession: 'possession', prefered: 'preferred',
  publically: 'publicly', realy: 'really', reccomend: 'recommend', recomend: 'recommend', refered: 'referred',
  relevent: 'relevant', resturant: 'restaurant', rythm: 'rhythm', sucessful: 'successful', successfull: 'successful',
  sucess: 'success', surprize: 'surprise', tommorow: 'tomorrow', tomorow: 'tomorrow', tommorrow: 'tomorrow',
  truely: 'truly', usefull: 'useful', wierd: 'weird', writting: 'writing', shoud: 'should', woudl: 'would',
  coudl: 'could', thier_: 'their', wil: 'will', bussiness: 'business', buisness: 'business', begining: 'beginning',
  beggining: 'beginning', cheif: 'chief', commited: 'committed', committment: 'commitment', comitment: 'commitment',
  decison: 'decision', desicion: 'decision', diffrent: 'different', diffrence: 'difference', dilema: 'dilemma',
  eigth: 'eighth', excercise: 'exercise', experiance: 'experience', familar: 'familiar', finaly: 'finally',
  fourty: 'forty', gaurd: 'guard', guage: 'gauge', harrass: 'harass', heighth: 'height', humourous: 'humorous',
  ignorence: 'ignorance', imediately: 'immediately', incidently: 'incidentally', intresting: 'interesting',
  interupt: 'interrupt', judgement_: 'judgment', lenght: 'length', liason: 'liaison',
  lisence: 'license', mispell: 'misspell', mischevious: 'mischievous', mispelled: 'misspelled', neighbour_: 'neighbour',
  nieghbor: 'neighbor', occurr: 'occur', oppurtunity: 'opportunity', oportunity: 'opportunity', paralel: 'parallel',
  percieve: 'perceive', perfomance: 'performance', performace: 'performance',
  personel: 'personnel', priviledge: 'privilege', probly: 'probably', proffesional: 'professional',
  professionnal: 'professional', pronounciation: 'pronunciation', quantaty: 'quantity', questionaire: 'questionnaire',
  refrence: 'reference', religous: 'religious', remeber: 'remember', repitition: 'repetition', responsability: 'responsibility',
  responsibilty: 'responsibility', ridiculus: 'ridiculous', scedule: 'schedule', shedule: 'schedule', sieze: 'seize',
  similiar: 'similar', sincerly: 'sincerely', speach: 'speech', stratagy: 'strategy', stregth: 'strength',
  succesful: 'successful', supercede: 'supersede', suprise: 'surprise', tendancy: 'tendency', threshhold: 'threshold',
  tounge: 'tongue', transfered: 'transferred', tyrany: 'tyranny', underate: 'underrate', unfortunatly: 'unfortunately',
  unfortunatley: 'unfortunately', unneccessary: 'unnecessary', vaccuum: 'vacuum', vegatable: 'vegetable',
  visable: 'visible', whereever: 'wherever', wholely: 'wholly', withdrawl: 'withdrawal',
  yeild: 'yield', irregardless: 'regardless', supposably: 'supposedly', excpeted: 'expected', expecially: 'especially',
  especialy: 'especially', thankyou: 'thank you', infact: 'in fact', aswell: 'as well', alright_: 'all right',
  agian: 'again', abotu: 'about', awsome: 'awesome', beutiful: 'beautiful', buisy: 'busy', carefull: 'careful',
  catagory: 'category', changeing: 'changing', clasic: 'classic', definate: 'definite', developement: 'development',
  dependant_: 'dependent', discription: 'description', evrything: 'everything', evryone: 'everyone',
  extreamly: 'extremely', feild: 'field', futher: 'further', hapens: 'happens', hopefuly: 'hopefully',
  importent: 'important', improvment: 'improvement', informaton: 'information', instanse: 'instance',
  knwo: 'know', mesage: 'message', mesages: 'messages', moneyy: 'money', nececary: 'necessary', nothign: 'nothing',
  numbr: 'number', obvioulsy: 'obviously', ofcourse: 'of course', peice: 'piece', plesae: 'please', pleasee: 'please',
  possibilty: 'possibility', problme: 'problem', progess: 'progress', recieves: 'receives', recieve_: 'receive',
  requirment: 'requirement', requirments: 'requirements', resouces: 'resources', resourse: 'resource',
  scheduel: 'schedule', sentance: 'sentence', somthing: 'something', sometimmes: 'sometimes', succeded: 'succeeded',
  sugest: 'suggest', suppport: 'support', swiming: 'swimming', teh_: 'the', thoughs: 'thoughts', throught: 'thought',
  timline: 'timeline', togeather: 'together', tonite: 'tonight', usally: 'usually', wating: 'waiting', waht: 'what',
  wnat: 'want', goin: 'going', yestarday: 'yesterday', yuo: 'you', youre_: "you're",
};
for (const k of Object.keys(TYPOS)) if (k.endsWith('_')) delete TYPOS[k];

const APOSTROPHES = {
  dont: "don't", doesnt: "doesn't", didnt: "didn't", isnt: "isn't", arent: "aren't", wasnt: "wasn't",
  werent: "weren't", hasnt: "hasn't", havent: "haven't", hadnt: "hadn't", wont: "won't", wouldnt: "wouldn't",
  couldnt: "couldn't", shouldnt: "shouldn't", cant: "can't", mustnt: "mustn't", im: "I'm", ive: "I've",
  youre: "you're", youve: "you've", theyre: "they're", theyve: "they've", weve: "we've", thats: "that's",
  whats: "what's", heres: "here's", theres: "there's", ill_: "I'll", youll: "you'll", wouldve: "would've",
  couldve: "could've", shouldve: "should've",
};
delete APOSTROPHES.ill_;

function fixSpelling(ctx, text) {
  const typoRe = new RegExp(`\\b(${alt(Object.keys(TYPOS))})\\b`, 'gi');
  text = sub(
    ctx, text, typoRe,
    (m) => { const r = TYPOS[m.toLowerCase()]; return r ? matchCase(m, r) : null; },
    'spelling',
    (m, out) => `Fixed the misspelling "${m}" (should be "${out}")`,
  );
  const apoRe = new RegExp(`\\b(${alt(Object.keys(APOSTROPHES))})\\b`, 'gi');
  text = sub(
    ctx, text, apoRe,
    (m) => {
      const r = APOSTROPHES[m.toLowerCase()];
      if (!r) return null;
      if (r.startsWith('I') && m !== m.toLowerCase() && m !== cap(m.toLowerCase())) return null; // "IM" (instant message)
      return matchCase(m, r);
    },
    'spelling',
    (m, out) => `Added the missing apostrophe: "${m}" -> "${out}"`,
  );
  // "its a / its been / its important" -> "it's"
  text = sub(
    ctx, text,
    /\b(its)\s+(a|an|been|not|going|gonna|getting|very|really|just|also|so|too|important|kind|sort|time|likely|clear|true|possible|easy|hard|okay|ok|fine|great|good|bad|ready|done|late|over|working|broken|correct|wrong)\b/gi,
    (m, [, next]) => `${matchCase(m, "it's")} ${next}`,
    'spelling',
    "\"its\" is possessive; \"it's\" (it is / it has) is needed here",
  );
  // "no" -> "know" where "no" cannot be a determiner or adverb: "I no what you mean", "we don't no why",
  // "let me no if ...". Requires a verb-like lead-in AND an object word (or clause end) so "no longer",
  // "to no avail" and "say no" are left alone.
  const OBJ = '(?:what|how|why|when|where|who|that|if|whether|about|him|her|them|us|me|the|this|it)';
  const knowReason = (m, out) => `"no" should be "know" (to have knowledge): "${m}" -> "${out}"`;
  text = sub(
    ctx, text, new RegExp(`\\b(?:I|you|we|they|who)\\s+no(?=\\s+${OBJ}\\b)`, 'gi'),
    (m) => m.replace(/no$/, 'know'), 'spelling', knowReason,
  );
  text = sub(
    ctx, text,
    new RegExp(`\\b(?:(?:do|does|did|will|would|can|could|should)\\s+not|[a-z]+n[\u2019']t|cannot|let\\s+(?:me|us|him|her|them|you))\\s+no(?=\\s+${OBJ}\\b|\\s*[.,!?;]|\\s*$)`, 'gi'),
    (m) => m.replace(/no$/, 'know'), 'spelling', knowReason,
  );
  return text;
}

// ---------------------------------------------------------------------------------------------
// 2. grammar
// ---------------------------------------------------------------------------------------------
const NOT_SINGULAR_NOUN = new Set([
  'people', 'children', 'men', 'women', 'police', 'folks', 'data', 'staff', 'team', 'public', 'others', 'media',
  'feet', 'teeth', 'mice', 'geese', 'family', 'group', 'committee', 'government', 'company', 'board', 'class',
  'majority', 'audience', 'crowd', 'couple', 'other', 'same', 'following', 'rest', 'first', 'last', 'next',
  'only', 'most', 'best', 'two', 'three', 'four', 'five', 'many', 'few', 'several', 'various', 'both', 'these',
  'those', 'who', 'what', 'which', 'way',
]);

const VOWEL_SOUND_EXCEPTIONS = /^(uni(?!n|m|d)|use|usu|uti|eu|one\b|once\b|ubi|ura|ut[ae])/i;
const SILENT_H = /^(honest|hour|heir|honou?r)/i;

function startsWithVowelSound(word) {
  if (SILENT_H.test(word)) return true;
  if (!/^[aeiou]/i.test(word)) return false;
  return !VOWEL_SOUND_EXCEPTIONS.test(word);
}

const atSentenceStart = (whole, offset) => /(^|[.!?:]\s+|\n\s*)$/.test(whole.slice(0, offset));

function fixGrammar(ctx, text) {
  const g = 'Fixed subject-verb agreement';

  // he/she/it + don't -> doesn't (also singular noun phrases: "the timeline dont")
  text = sub(ctx, text, /\b(he|she|it|this|everyone|everybody|someone|somebody|nobody)\s+(don't|do not)\b/gi,
    (m, [s, v]) => `${s} ${v.toLowerCase() === "don't" ? "doesn't" : 'does not'}`, 'grammar',
    (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\b(the|this|our|your|his|her|their|its|my)\s+([a-z]+)\s+(don't|do not)\b/gi,
    (m, [det, noun, v]) => {
      const n = noun.toLowerCase();
      if (NOT_SINGULAR_NOUN.has(n) || n.endsWith('s')) return null;
      return `${det} ${noun} ${v.toLowerCase() === "don't" ? "doesn't" : 'does not'}`;
    }, 'grammar', (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\b(they|we|you|I)\s+(doesn't|does not)\b/gi,
    (m, [s, v]) => `${s} ${v.toLowerCase() === "doesn't" ? "don't" : 'do not'}`, 'grammar',
    (m, out) => `${g}: "${m}" -> "${out}"`);

  // he/she/it have -> has (but not after auxiliaries: "did he have")
  text = sub(ctx, text,
    /(?<!\b(?:did|do|does|will|would|can|could|should|may|might|must|shall|to|let|why|how|what|where|when|if|then|not|never|ever|make|made|makes|help|helps|have|had|has|didn't|don't|doesn't|won't|wouldn't|couldn't|shouldn't|can't|cannot)\s)\b(he|she|it)\s+have\b/gi,
    (m, [s]) => `${s} has`, 'grammar', (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\b(he|she|it)\s+are\b/gi, (m, [s]) => `${s} is`, 'grammar', (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\b(they|we|you)\s+is\b/gi, (m, [s]) => `${s} are`, 'grammar', (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\b(we|you|they)\s+was\b/gi, (m, [s]) => `${s} were`, 'grammar', (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\b(they|we|you|I)\s+has\b/gi, (m, [s]) => `${s} have`, 'grammar', (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\b(people|children|men|women|these|those)\s+(is|was|has)\b/gi,
    (m, [s, v]) => `${s} ${{ is: 'are', was: 'were', has: 'have' }[v.toLowerCase()]}`, 'grammar',
    (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\btheir\s+(going|gonna|not|being|doing|coming|always|welcome|working|trying)\b/gi,
    (m, [w]) => `${matchCase(m, "they're")} ${w}`, 'grammar', (m, out) => `"their" is possessive; "they're" (they are) is needed here: "${m}" -> "${out}"`);
  text = sub(ctx, text, /(^|[.!?,;:]\s*|\b(?:so|and|but|ok|okay|well|then|now|please)\s+)lets(?=\s+(?:go|get|start|see|talk|meet|make|try|schedule|discuss|do|take|review|finish|move|keep|look|check|plan|set|work|begin|figure|catch|wrap|focus|add|find|have|think|aim|use|build|ship|hop|sync|connect|chat|jump)\b)/gi,
    (m, [lead]) => `${lead}${/^l/.test(m.slice(lead.length)) ? "let's" : "Let's"}`, 'spelling', '"lets" needs an apostrophe here: "let\'s" means "let us"');
  text = sub(ctx, text, /\btheir\s+(are|is|was|were|isn't|aren't|wasn't|weren't)\b/gi,
    (m, [v]) => `${matchCase(m, 'there')} ${v}`, 'grammar', (m, out) => `"their" is possessive; "there" is needed here: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\b(things|items|issues|points|questions|details|steps|parts|ones|people|those)\s+(?:that|who)\s+(was|is|has)(n't)?(?![\w'])/gi,
    (m, [, v, nt]) => m.replace(/\b(was|is|has)(n't)?$/i, ({ was: 'were', is: 'are', has: 'have' })[v.toLowerCase()] + (nt || '')), 'grammar',
    (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\b(everyone|everybody|someone|somebody|anyone|nobody)\s+(are|were|have)\b/gi,
    (m, [s, v]) => `${s} ${{ are: 'is', were: 'was', have: 'has' }[v.toLowerCase()]}`, 'grammar',
    (m, out) => `${g}: "${m}" -> "${out}"`);
  text = sub(ctx, text, /\bthere\s+(is|was)\s+(many|several|a few|two|three|four|five|six|numerous|both)\b/gi,
    (m, [v, q]) => `there ${v.toLowerCase() === 'is' ? 'are' : 'were'} ${q}`.replace(/^there/, m.slice(0, 5)),
    'grammar', (m, out) => `${g}: "${m}" -> "${out}"`);
  // singular noun + bare verb: "the budget seem" -> "the budget seems"
  text = sub(ctx, text,
    /\b(the|this|our|your|his|her|their|its|my)\s+([a-z]+)\s+(seem|appear|remain|contain|require|include|become|involve|represent)\b/gi,
    (m, [det, noun, verb]) => {
      const n = noun.toLowerCase();
      if (NOT_SINGULAR_NOUN.has(n) || n.endsWith('s')) return null;
      return `${det} ${noun} ${verb}s`;
    }, 'grammar', (m, out) => `${g}: "${m}" -> "${out}"`);

  // "to high" -> "too high" after a linking verb
  text = sub(ctx, text,
    /\b(is|are|was|were|be|been|being|am|seems?|looks?|feels?|sounds?|gets?|getting|stays?|remains?|becomes?|isn't|aren't|wasn't|a bit|a little|way|far|much|really|just|not)\s+to\s+(high|low|much|many|late|early|long|short|big|small|expensive|slow|fast|hard|difficult|soft|loud|far|good|bad|hot|cold|busy|tight|risky|complex|little)\b/gi,
    (m, [pre, adj]) => `${pre} too ${adj}`, 'grammar', (m, out) => `Fixed "to" vs "too": "${m}" -> "${out}"`);

  text = sub(ctx, text, /\b(could|should|would|must|might)\s+of\b/gi, (m, [v]) => `${v} have`, 'grammar',
    (m, out) => `"of" is a mishearing of "have": "${m}" -> "${out}"`);
  text = sub(ctx, text, /\byour\s+(welcome|going|not|being|doing|gonna|so|very|too)\b/gi,
    (m, [w]) => `${matchCase(m, "you're")} ${w}`, 'grammar', (m, out) => `"your" is possessive; "you're" (you are) is needed: "${m}" -> "${out}"`);
  text = sub(ctx, text,
    /\b(more|less|better|worse|rather|greater|bigger|larger|smaller|faster|slower|higher|lower|older|newer|easier|harder|cheaper|longer|shorter|stronger)\s+then\b/gi,
    (m, [c]) => `${c} than`, 'grammar', (m, out) => `Used "than" (comparison) instead of "then": "${m}" -> "${out}"`);
  text = sub(ctx, text, /\bbetween you and I\b/gi, (m) => matchCase(m, 'between you and me'), 'grammar',
    '"me" is the correct object pronoun after "between"');
  text = sub(ctx, text, /\bdifferent than\b/gi, (m) => matchCase(m, 'different from'), 'grammar',
    '"different from" is the standard form');
  text = sub(ctx, text, /\bless\s+(people|items|errors|mistakes|customers|users|bugs|emails|meetings|questions|calls|hours)\b/gi,
    (m, [n]) => `${matchCase(m, 'fewer')} ${n}`, 'grammar', '"fewer" is used with countable nouns');
  text = sub(ctx, text, /\bamount of\s+(people|items|errors|mistakes|customers|users|bugs|emails|meetings|questions|calls)\b/gi,
    (m, [n]) => `${matchCase(m, 'number of')} ${n}`, 'grammar', '"number of" is used with countable nouns');

  // a / an
  text = sub(ctx, text, /\b(a|an|A|An)\s+([A-Za-z][A-Za-z'-]*)/g,
    (m, [art, word], offset, whole) => {
      if (/^[A-Z]{2,}s?$/.test(word)) return null; // acronyms (an SQL / a FAQ) depend on pronunciation
      if (/^(?:is|are|and|or|as|in|of|if|at|on|it|its|us|up|am|an|a|i)$/i.test(word)) return null; // "variable a is ..." 
      if (art[0] === 'A' && !atSentenceStart(whole, offset)) return null; // "Plan A is ..."
      const wantAn = startsWithVowelSound(word);
      const isAn = art.toLowerCase() === 'an';
      if (wantAn === isAn) return null;
      const next = wantAn ? 'an' : 'a';
      return m.replace(/^\w+/, art[0] === 'A' ? cap(next) : next);
    }, 'grammar', (m, out) => `Used the correct article: "${m}" -> "${out}"`);

  // repeated words ("the the")
  text = sub(ctx, text, /\b([A-Za-z]+)(\s+)\1\b/gi,
    (m, [w]) => (['had', 'that'].includes(w.toLowerCase()) ? null : w), 'grammar',
    (m) => `Removed the repeated word "${m.split(/\s+/)[0]}"`);

  // lone "i" -> "I"
  text = sub(ctx, text, /\bi\b(?!\.\w|\))/g, () => 'I', 'capitalization', 'Capitalised the pronoun "I"');
  return text;
}

// ---------------------------------------------------------------------------------------------
// 3. punctuation
// ---------------------------------------------------------------------------------------------
const TRANSITIONS = ['however', 'therefore', 'moreover', 'furthermore', 'additionally', 'unfortunately', 'otherwise',
  'meanwhile', 'consequently', 'nevertheless', 'fortunately', 'also', 'anyway', 'finally'];

function fixPunctuation(ctx, text, { collapseMarks, introCommas }) {
  text = sub(ctx, text, /(\S+)[ \t]{2,}(?=(\S+))/g,
    (m, [a, b]) => ({ text: `${a} `, before: `${a}  ${b}`, after: `${a} ${b}` }), 'punctuation',
    'Collapsed a double space into a single space');
  text = sub(ctx, text, /(\w+)[ \t]+([,;:!?])(?=\s|$|[A-Za-z])/g, (m, [w, p]) => `${w}${p}`, 'punctuation',
    'Removed the space before the punctuation mark');
  text = sub(ctx, text, /(\w+)[ \t]+(\.)(?=\s|$|[A-Z][a-z])/g, (m, [w, p]) => `${w}${p}`, 'punctuation',
    'Removed the space before the full stop');
  text = sub(ctx, text, /([A-Za-z]{2,})([,;:])(?=[A-Za-z])/g, (m, [w, p]) => `${w}${p} `, 'punctuation',
    'Added the missing space after the punctuation mark');
  text = sub(ctx, text, /([a-z]{2,})\.(?=[A-Z][a-z])/g, (m, [w]) => `${w}. `, 'punctuation',
    'Added the missing space between sentences');
  text = sub(ctx, text, /([a-z])([?!])(?=[A-Z])/g, (m, [w, p]) => `${w}${p} `, 'punctuation',
    'Added the missing space between sentences');
  if (collapseMarks) {
    text = sub(ctx, text, /!{2,}/g, () => '!', 'punctuation', 'Reduced repeated exclamation marks to one');
    text = sub(ctx, text, /\?{2,}/g, () => '?', 'punctuation', 'Reduced repeated question marks to one');
  } else {
    text = sub(ctx, text, /!{3,}/g, () => '!!', 'punctuation', 'Trimmed a long run of exclamation marks');
    text = sub(ctx, text, /\?{3,}/g, () => '??', 'punctuation', 'Trimmed a long run of question marks');
  }
  text = sub(ctx, text, /\.{4,}/g, () => '...', 'punctuation', 'Normalised the ellipsis to three dots');
  text = sub(ctx, text, /(?<![.\d])\.\.(?!\.)/g, () => '.', 'punctuation', 'Replaced a double full stop with one');
  text = sub(ctx, text, /,{2,}/g, () => ',', 'punctuation', 'Removed a duplicated comma');
  if (introCommas) {
    const re = new RegExp(`(^|[.!?]\\s+|\\n[ \\t]*)(${alt(TRANSITIONS)})(?=[ \\t]+[A-Za-z])`, 'gi');
    text = sub(ctx, text, re, (m, [lead, w]) => `${lead}${w},`, 'punctuation',
      (m, out, [, w]) => `Added a comma after the introductory word "${w}"`);
  }
  return text;
}

// ---------------------------------------------------------------------------------------------
// 4. tone
// ---------------------------------------------------------------------------------------------
const EXPAND = {
  "can't": 'cannot', "won't": 'will not', "shan't": 'shall not', "don't": 'do not', "doesn't": 'does not',
  "didn't": 'did not', "isn't": 'is not', "aren't": 'are not', "wasn't": 'was not', "weren't": 'were not',
  "hasn't": 'has not', "haven't": 'have not', "hadn't": 'had not', "wouldn't": 'would not', "couldn't": 'could not',
  "shouldn't": 'should not', "mustn't": 'must not', "needn't": 'need not',
  "i'm": 'I am', "you're": 'you are', "we're": 'we are', "they're": 'they are',
  "i've": 'I have', "you've": 'you have', "we've": 'we have', "they've": 'they have',
  "i'll": 'I will', "you'll": 'you will', "we'll": 'we will', "they'll": 'they will', "he'll": 'he will',
  "she'll": 'she will', "it'll": 'it will', "that'll": 'that will',
  "i'd": 'I would', "you'd": 'you would', "we'd": 'we would', "they'd": 'they would', "he'd": 'he would',
  "she'd": 'she would', "let's": 'let us', "would've": 'would have', "could've": 'could have', "should've": 'should have',
};
const IS_OR_HAS = new Set(["he's", "she's", "it's", "that's", "there's", "here's", "what's", "who's", "where's"]);
const PAST_PARTICIPLE_NEXT = /^(been|got|gone|had|done|become|taken|made|come|seen|written|finished|started|just|already|never|always|ever)\b/i;

function expandContractions(ctx, text) {
  return sub(ctx, text, /\b([A-Za-z]+['’](?:t|s|re|ve|ll|d|m))\b/g,
    (m, [word], offset, whole) => {
      const key = straight(word).toLowerCase();
      let rep = EXPAND[key];
      if (!rep && IS_OR_HAS.has(key)) {
        const base = key.slice(0, -2);
        const next = whole.slice(offset + m.length).trimStart();
        rep = `${base} ${PAST_PARTICIPLE_NEXT.test(next) ? 'has' : 'is'}`;
      }
      if (!rep) return null;
      return matchCase(word, rep);
    }, 'contraction', (m, out) => `Expanded "${m}" to "${out}" for a formal register`);
}

const PARTICIPLES = 'been|already|just|never|got|had|done|seen|received|sent|attached|finished|completed|started|read|heard|tried|checked|reviewed|updated|asked|noticed|made|taken|decided|talked|spoken';
function contractPhrases(ctx, text) {
  const why = (m, out) => `Contracted "${m}" to "${out}" for a conversational tone`;
  const t = 'contraction';
  text = sub(ctx, text, /\b(do|does|did|is|are|was|were|has|have|had|would|could|should|must)\s+not\b/gi,
    (m, [v]) => matchCase(m, `${v.toLowerCase()}n't`), t, why);
  text = sub(ctx, text, /\bcan\s?not\b/gi, (m) => matchCase(m, "can't"), t, why);
  text = sub(ctx, text, /\bwill\s+not\b/gi, (m) => matchCase(m, "won't"), t, why);
  text = sub(ctx, text, /\bI\s+am\b/g, () => "I'm", t, why);
  text = sub(ctx, text, /\b(you|we|they)\s+are\b/gi, (m, [p]) => `${p}'re`, t, why);
  text = sub(ctx, text, /\b(he|she|it|that|there|here|what|who)\s+is\b(?=\s+[A-Za-z])/gi, (m, [p]) => `${p}'s`, t, why);
  text = sub(ctx, text, /\b(I|you|we|they|he|she|it|that|there)\s+will\b/gi, (m, [p]) => `${p}'ll`, t, why);
  text = sub(ctx, text, /\b(I|you|we|they|he|she)\s+would\b/gi, (m, [p]) => `${p}'d`, t, why);
  text = sub(ctx, text, new RegExp(`\\b(I|you|we|they)\\s+have(?=\\s+(?:${PARTICIPLES})\\b)`, 'gi'),
    (m, [p]) => `${p}'ve`, t, why);
  text = sub(ctx, text, /\blet us\b/gi, (m) => matchCase(m, "let's"), t, why);
  return text;
}

// Plain-language / anti-wordiness phrases. [regex source, replacement, optional reason]
const WORDY = [
  [',\\s+in order to', ' to'], ['in order to', 'to'], ['so as to', 'to'], ['due to the fact that', 'because'], ['owing to the fact that', 'because'],
  ['because of the fact that', 'because'], ['despite the fact that', 'although'], ['in spite of the fact that', 'although'],
  ['in the event that', 'if'], ['at this point in time', 'now'], ['at the present time', 'currently'], ['at this time', 'now'],
  ['in the near future', 'soon'], ['prior to', 'before'], ['subsequent to', 'after'],
  ['with regards? to|in regards? to|in reference to', 'regarding'], ['for the purpose of', 'for'],
  ['(?:has|have) the ability to', 'can'], ['is able to|are able to', 'can'], ['was able to', 'could'],
  ['a large number of', 'many'], ['a number of', 'several'], ['the majority of|a majority of', 'most'],
  ['each and every', 'every'], ['first and foremost', 'first'], ['end result', 'result'], ['final outcome', 'outcome'],
  ['past history', 'history'], ['future plans', 'plans'], ['close proximity', 'proximity'],
  ['completely finished', 'finished'], ['absolutely essential', 'essential'], ['advance planning', 'planning'],
  ['make a decision', 'decide'], ['come to a conclusion', 'conclude'], ['take into consideration', 'consider'],
  ['give consideration to', 'consider'], ['on a daily basis', 'daily'], ['on a weekly basis', 'weekly'],
  ['on a regular basis', 'regularly'], ['whether or not', 'whether'], ['the reason why', 'the reason'],
  ['the reason is because', 'the reason is that'], ['with the exception of', 'except'], ['in the absence of', 'without'],
  ['until such time as', 'until'], ['in close proximity to|in the vicinity of', 'near'], ['at all times', 'always'],
  ['utilizing|utilising', 'using'], ['utilization|utilisation', 'use'], ['utilizes|utilises', 'uses'],
  ['utilized|utilised', 'used'], ['utilize|utilise', 'use'],
  ['is going to|are going to', 'will'],
];
// Phrases that can simply be deleted (the sentence still reads fine).
const DELETABLE = [
  'needless to say', 'it goes without saying that', 'it is important to note that', 'it should be noted that',
  'it is worth noting that', 'please be advised that', 'as a matter of fact', 'for what it is worth',
];

const FORMAL_SLANG = [
  ['gonna', 'going to'], ['wanna', 'want to'], ['gotta', 'have to'], ['kinda', 'somewhat'], ['sorta', 'somewhat'],
  ['gimme', 'give me'], ['lemme', 'let me'], ['dunno', 'do not know'], ['yeah|yep|yup', 'yes'], ['nope', 'no'],
  ['thx|thnx|tnx', 'thank you'], ['pls|plz', 'please'], ['asap', 'as soon as possible'], ['fyi', 'for your information'],
  ['btw', 'by the way'], ['cuz|coz', 'because'], ['tho', 'though'], ['u', 'you'], ['ur', 'your'],
];
const FORMAL_VOCAB = [
  ['reach out to', 'contact'], ['get back to you', 'respond to you'], ['touch base', 'confer'], ['check out', 'review'],
  ['look into', 'investigate'], ['figure out', 'determine'], ['go over', 'review'], ['a bunch of', 'several'],
  ['lots of(?= \\w+s\\b)|tons of(?= \\w+s\\b)', 'many'],
  ["(?<=(?:is|are|was|were|be|am|seems?|feels?|looks?|sounds?|so|it's|that's|get|gets)\\s)(?:kind|sort) of", 'somewhat'], ['pretty (?=good|bad|important|clear|sure|much)', 'quite '],
  ['really', 'truly'], ['super', 'extremely'], ['huge', 'substantial'], ['awesome|amazing', 'excellent'],
  ['kids', 'children'], ['buy', 'purchase'], ['thanks', 'thank you'], ['guys', 'everyone'],
  ['help (?=you|us|me|them|him|her|with)', 'assist '], ['tell (?=you|us|me|them)', 'inform '],
  ['ask for', 'request'], ['I need', 'I require'], ['right now', 'currently'],
];

const CASUAL_VOCAB = [
  ['(?<!\\b(?:a|the|my|our|your|this|that|their|his|her|any|one|each|first|recent|new)\\s)purchase', 'buy'], ['assistance', 'help'], ['assisting', 'helping'], ['assisted', 'helped'], ['assists', 'helps'],
  ['assist', 'help'], ['requires', 'needs'], ['required', 'needed'], ['require', 'need'], ['commence', 'start'],
  ['terminate', 'end'], ['inquire|enquire', 'ask'], ['additional', 'extra'], ['sufficient', 'enough'],
  ['approximately', 'about'], ['numerous', 'many'], ['queries', 'questions'], ['obtain', 'get'], ['demonstrate', 'show'],
  ['inform (?=you|us|me|them|him|her)', 'tell '], ['children', 'kids'], ['(?<=\\bto )attempt', 'try'], ['comprehend', 'understand'],
  ['subsequently', 'then'], ['consequently|therefore', 'so'], ['furthermore|moreover|additionally', 'also'],
  ['nevertheless', 'still'], ['in regards? to|with regards? to|pertaining to|in relation to|regarding', 'about'],
  ['prior to', 'before'], ['kindly', 'please'], ['personnel|individuals', 'people'], ['residence', 'home'],
  ['ascertain', 'find out'], ['endeavou?r', 'try'], ['at your earliest convenience', 'when you can'],
  ['the aforementioned', 'the'], ['it is requested that', 'we ask that'], ['it is recommended that', 'we recommend that'],
  ['please find attached', "here's"],
];

function greetingAndSignoff(ctx, text, mode) {
  if (mode === 'formal') {
    text = sub(ctx, text, /^(?:hey|hi|hello|hiya|yo)\s+(there|all|everyone|everybody|team|folks|guys)\b[,!]?/gim,
      (m, [who]) => (/^(team)$/i.test(who) ? 'Hello team,' : 'Hello everyone,'), 'tone',
      'Swapped the casual greeting for a professional one');
    text = sub(ctx, text, /^(?:hey|hi|hello|hiya|yo)[ ,]+(?!(?:there|all|everyone|everybody|team|folks|guys)\b)([A-Za-z][\w'-]*)[,!]?(?=[ \t]*(?:\n|$))/gim,
      (m, [name]) => `Dear ${cap(name)},`, 'tone', 'Used a formal salutation ("Dear ...")');
    text = sub(ctx, text, /^(?:thanks|thx|cheers|later|ttyl|take care|best|thanks again),?[ \t]*$/gim,
      () => 'Best regards,', 'tone', 'Used a professional sign-off');
  } else {
    text = sub(ctx, text, /^dear\s+(.+?)[ \t]*,/gim,
      (m, [name]) => {
        const n = name.trim();
        if (/^(mr|mrs|ms|dr|prof)\b/i.test(n)) return `Hello ${n},`;
        if (/sir\s*(?:or|\/)\s*madam|madam\s*(?:or|\/)\s*sir/i.test(n)) return 'Hello,';
        if (/^team$/i.test(n)) return 'Hi team,';
        if (/^(all|colleagues?|staff|employees|everyone|members|customers|users|valued customers?)$/i.test(n)) return 'Hi everyone,';
        return `Hi ${n},`;
      }, 'tone', 'Swapped the formal salutation for a friendlier one');
    text = sub(ctx, text,
      /^(?:sincerely|best regards|kind regards|warm regards|regards|yours sincerely|yours faithfully|respectfully|with kind regards|yours truly),?[ \t]*$/gim,
      () => 'Best,', 'tone', 'Used a relaxed sign-off');
  }
  return text;
}

const FILLER_VERBS = 'wanted|wondering|checking|following|writing|letting|reaching|touching|trying|need|want|wonder|hope|thought|realized|realised|noticed|remembered';
const FILLER_WORDS = ['basically', 'literally', 'actually', 'honestly', 'obviously', 'totally', 'simply', 'really', 'very', 'quite', 'pretty much', 'kinda', 'sorta', 'to be honest', 'to be fair', 'as you know', 'as you may know'];

/** Removes `words` (and a trailing comma) while keeping the surrounding spacing intact. */
function removeWords(ctx, text, words, type, reasonFn) {
  const re = new RegExp(`(^|[\\s(])(?:${alt(words)})\\b,?[ \\t]*`, 'gi');
  return sub(ctx, text, re, (m, [lead]) => lead, type, reasonFn);
}

const SHORT_LONG_PHRASES = [
  // [regex source, replacement]
  ["I\\s+(?:just\\s+)?wanted\\s+to\\s+(?:reach\\s+out(?:\\s+to\\s+you)?\\s+and\\s+)?(?:let\\s+you\\s+know|inform\\s+you)(?:\\s+that)?", ''],
  ["I\\s+(?:am|'m)\\s+writing\\s+to\\s+(?:let\\s+you\\s+know|inform\\s+you)(?:\\s+that)?", ''],
  ["I\\s+was\\s+(?:just\\s+)?wondering\\s+if\\s+you\\s+could(?:\\s+maybe)?", 'Could you'],
  ["I\\s+would\\s+like\\s+to\\s+ask\\s+if\\s+you\\s+could", 'Could you'],
  ["would\\s+it\\s+be\\s+possible\\s+for\\s+you\\s+to", 'could you'],
  ["I\\s+(?:would|'d)\\s+like\\s+to\\s+take\\s+this\\s+opportunity\\s+to", ''],
  ["please\\s+(?:do\\s+not|don't)\\s+hesitate\\s+to\\s+(?:contact|reach\\s+out\\s+to|call)\\s+(?:me|us)", 'Contact me'],
  ["(?:do\\s+not|don't)\\s+hesitate\\s+to\\s+(?:contact|reach\\s+out\\s+to|call)\\s+(?:me|us)", 'ask'],
  ["(?:please\\s+)?(?:do\\s+not|don't)\\s+hesitate\\s+to(?=\\s+(?:contact|call|reach))", ''],
  ["should\\s+you\\s+have\\s+any\\s+(?:questions|queries|concerns)", 'if you have questions'],
  ["please\\s+let\\s+me\\s+know\\s+if\\s+you\\s+have\\s+any\\s+(?:questions|queries|concerns)", 'Questions? Let me know'],
  ["please\\s+note\\s+that", ''],
  ["as\\s+soon\\s+as\\s+possible", 'ASAP'],
  ["in\\s+addition(?=,)", 'also'],
];
const SHORT_LEADINS = ['in conclusion', 'to summarize', 'to sum up'];
const SHORT_LEADINS_COMMA = ['anyway', 'so basically', 'well', 'overall', 'so', 'basically'];
const SHORT_SLANG = [['thx|thnx|tnx', 'thanks'], ['pls|plz', 'please'], ['asap', 'ASAP'], ['btw', 'BTW'], ['fyi', 'FYI']];
const HEDGE_WORDS_MILD = ['possibly', 'somewhat'];
const HEDGE_WORDS = ['maybe', 'perhaps', 'probably'];

const PLEASANTRY = [
  /^I\s+hope\s+(?:this|you|all|that|everything)\b[^.!?]*(?:well|day|week|weekend|good|great|fine|safe)[^.!?]*[.!?]?$/i,
  /^hope\s+(?:this|you|all|everything)\b[^.!?]*(?:well|day|week|weekend|good|great|fine|safe)[^.!?]*[.!?]?$/i,
  /^I\s+apologi[sz]e\s+for\s+(?:any|the)\s+inconvenience[^.!?]*[.!?]?$/i,
  /^we\s+apologi[sz]e\s+for\s+(?:any|the)\s+inconvenience[^.!?]*[.!?]?$/i,
  /^thank\s+you\s+for\s+your\s+(?:time|patience|understanding|attention)[^.!?]*[.!?]?$/i,
  /^I\s+look\s+forward\s+to\s+hearing\s+from\s+you[^.!?]*[.!?]?$/i,
];

function dropPleasantries(ctx, text) {
  return text.split('\n').map((line) => {
    if (!line.trim()) return line;
    const sentences = line.split(/(?<=[.!?])\s+(?=\S)/);
    if (sentences.length === 1 && sentences[0].split(/\s+/).length < 5) return line;
    const kept = [];
    for (const s of sentences) {
      const g = s.match(/^((?:hi|hello|hey|dear)\s+[^,.!?\n]+,)\s*([\s\S]*)$/i); // "Hi Sam, I hope ..."
      const body = g ? g[2] : s;
      if (body && PLEASANTRY.some((re) => re.test(body.trim()))) {
        ctx.changes.push({ type: 'structure', before: body.trim(), after: '', reason: 'Dropped a pleasantry that adds length but no information' });
        if (g) kept.push(`${g[1]}\n\n`);
      } else kept.push(s);
    }
    return kept.join(' ').replace(/\n\n +/g, '\n\n');
  }).join('\n');
}

function applyWordy(ctx, text) {
  text = phraseRules(ctx, text, WORDY, 'wordiness', 'shorter with the same meaning');
  for (const phrase of DELETABLE) {
    text = removeWords(ctx, text, [phrase], 'wordiness', (m) => `Removed the filler phrase "${m.trim().replace(/,$/, '')}"`);
  }
  return text;
}

function applyTone(ctx, text, mode, intensity, audience) {
  if (mode === 'formal') {
    if (intensity >= 2) text = greetingAndSignoff(ctx, text, mode);
    text = expandContractions(ctx, text);
    text = phraseRules(ctx, text, FORMAL_SLANG, 'vocabulary', 'slang and abbreviations are too informal for a formal register');
    if (intensity >= 2) {
      text = sub(ctx, text, /(^|[.!?]\s+|\n[ \t]*)(?:sorry\s+(?:for|about))\b/gi, (m, [lead]) => `${lead}I apologize for`, 'tone',
        'A formal apology reads better as "I apologize for"');
      text = sub(ctx, text, /(^|[.!?]\s+|\n[ \t]*)let\s+me\s+know\b/gi, (m, [lead]) => `${lead}Please let me know`, 'tone',
        'Added "please" to keep the request courteous');
      text = phraseRules(ctx, text, FORMAL_VOCAB, 'vocabulary', 'a more formal word choice');
      text = applyWordy(ctx, text);
      text = removeWords(ctx, text, ['basically', 'literally', 'honestly', 'totally'], 'wordiness',
        (m) => `Removed the casual filler "${m.trim().replace(/^[(,\s]+|,$/g, '')}"`);
      text = sub(ctx, text, new RegExp(`(^|\\s)just\\s+(?=(?:${FILLER_VERBS})\\b)`, 'gi'), (m, [lead]) => lead, 'wordiness',
        'Removed the softener "just"');
    }
    if (intensity >= 3 || audience === 'executive') {
      text = sub(ctx, text, /!+/g, () => '.', 'tone',
        'Exclamation marks can read as over-excited in formal writing');
    }
  } else if (mode === 'casual') {
    if (intensity >= 2) text = greetingAndSignoff(ctx, text, mode);
    text = sub(ctx, text, /\bthank you\b(?!\s+(?:very|so)\b)/gi, (m) => matchCase(m, 'thanks'), 'vocabulary',
      '"Thanks" sounds friendlier than "Thank you"');
    text = sub(ctx, text, /\b(?:i|we)\s+apologi[sz]e\s+for\b/gi, () => 'Sorry for', 'tone', 'A plain "Sorry for" sounds more natural');
    text = sub(ctx, text, /\bshould\s+you\s+have\s+any\b/gi, (m) => matchCase(m, 'if you have any'), 'vocabulary',
      '"If you have any" is the everyday way to say it');
    text = sub(ctx, text, /\b(?:please\s+)?(?:do\s+not|don't)\s+hesitate\s+to\s+(?:contact|reach\s+out\s+to|call)\s+(?:me|us)\b/gi,
      (m) => matchCase(m, 'just ask'), 'tone', 'Swapped the stiff closing for a relaxed one');
    text = sub(ctx, text, /\b(?:please\s+)?(?:do\s+not|don't)\s+hesitate\s+to\b/gi,
      (m) => matchCase(m, 'feel free to'), 'tone', 'A friendlier way to invite questions');
    text = sub(ctx, text, /(^|[.!?]\s+|\n[ \t]*)however,?\s+(?=[A-Za-z])/gi, (m, [lead]) => `${lead}But `, 'vocabulary',
      '"But" is the conversational way to introduce a contrast');
    if (intensity >= 2) {
      text = phraseRules(ctx, text, CASUAL_VOCAB, 'vocabulary', 'plainer, more conversational wording');
      text = applyWordy(ctx, text);
    }
    if (intensity >= 3) {
      text = removeWords(ctx, text, ['basically', 'literally', 'honestly'], 'wordiness',
        (m) => `Removed the filler "${m.trim().replace(/^[(,\s]+|,$/g, '')}"`);
    }
    text = contractPhrases(ctx, text);
  } else if (mode === 'short') {
    text = phraseRules(ctx, text, SHORT_SLANG, 'vocabulary', 'standard spelling, same length or shorter');
    text = sub(ctx, text, /\bthank\s+you\s+(?:very\s+much|so\s+much|in\s+advance)\b/gi, (m) => matchCase(m, 'thanks'), 'wordiness',
      (m) => `Shortened "${m}" to "thanks"`);
    text = sub(ctx, text, /(^|[\s(])(?:you know|I mean),[ \t]*/gi, (m, [lead]) => lead, 'wordiness', 'Removed a spoken-language filler');
    text = sub(ctx, text, new RegExp(`(^|\\s)just\\s+(?=(?:${FILLER_VERBS})\\b)`, 'gi'), (m, [lead]) => lead, 'wordiness', 'Removed the softener "just"');
    text = sub(ctx, text, /(^|\s)(?<=\b(?:is|are|was|were|be|am|seems?|feels?|so|get|gets|it's|that's|its)\s)(?:kind|sort)\s+of\s+/gi, (m, [lead]) => lead, 'wordiness',
      'Removed the hedge "kind of / sort of"');
    text = removeWords(ctx, text, FILLER_WORDS, 'wordiness',
      (m) => `Removed the filler "${m.trim().replace(/^[(,\s]+|,$/g, '')}"`);
    for (const [from, to] of SHORT_LONG_PHRASES) {
      const re = new RegExp(`(^|[\\s(])(?:${from})\\b[ \\t]*,?`, 'gi');
      text = sub(ctx, text, re, (m, [lead], offset, whole) => {
        if (!to) return lead;
        const starts = atSentenceStart(whole, offset + lead.length);
        const rep = starts ? cap(to) : (to === 'ASAP' ? to : to[0].toLowerCase() + to.slice(1));
        return `${lead}${rep}${/[,]$/.test(m.trimEnd()) ? ',' : ''}${/\s$/.test(m) ? ' ' : ''}`;
      }, 'wordiness', (m, out) => (out.trim() ? `Shortened "${m.trim()}" to "${out.trim()}"` : `Cut the wordy lead-in "${m.trim().replace(/,$/, '')}"`));
    }
    text = applyWordy(ctx, text);
    text = sub(ctx, text, new RegExp(`(^|[.!?]\\s+|\\n[ \\t]*)(?:${alt(SHORT_LEADINS)}),?[ \\t]*|(^|[.!?]\\s+|\\n[ \\t]*)(?:${alt(SHORT_LEADINS_COMMA)}),[ \\t]*`, 'gi'),
      (m, [a, b]) => a ?? b ?? '', 'wordiness', (m) => `Dropped the lead-in "${m.replace(/^[.!?\s]+/, '').replace(/[,\s]+$/, '')}"`);
    text = sub(ctx, text, /(^|[.!?]\s+|\n[ \t]*)(?:furthermore|moreover|additionally)\b,?\s*/gi, (m, [lead]) => `${lead}Also, `, 'wordiness', 'Shortened the lead-in to "Also"');
    text = sub(ctx, text, /\bI\s+(?:just\s+)?(?:think|guess|believe|feel|suppose|reckon)(?:\s+that)?(?=\s+(?:we|you|it|this|that|they|he|she|the|our|there|my|your|their|these|those|a|an)\b)\s*/gi,
      () => '', 'wordiness', 'Dropped the hedge "I think" - the statement stands on its own');
    text = sub(ctx, text, /\b(?:in my opinion|at the end of the day)\b,?\s*/gi, () => '', 'wordiness', 'Dropped a phrase that adds no information');
    if (intensity >= 2) text = dropPleasantries(ctx, text);
    if (intensity >= 2) {
      const hedge = (m) => `Cut the hedge "${m.trim().replace(/^[(,\s]+|,$/g, '')}"`;
      text = removeWords(ctx, text, HEDGE_WORDS_MILD, 'wordiness', hedge);
      text = sub(ctx, text, /(^|[\s(])(?:a little bit|a bit)\b(?!\s+(?:of|ago|longer|later|earlier|more|less)\b),?[ \t]*/gi,
        (m, [lead]) => lead, 'wordiness', hedge);
    }
    if (intensity >= 3) {
      text = removeWords(ctx, text, HEDGE_WORDS, 'wordiness', (m) => `Cut the hedge "${m.trim().replace(/^[(,\s]+|,$/g, '')}"`);
    }
    text = contractPhrases(ctx, text);
    if (audience === 'executive') text = sub(ctx, text, /!+/g, () => '.', 'tone', 'Exclamation marks were removed for an executive reader');
  }
  return text;
}


// ---------------------------------------------------------------------------------------------
// 5. capitalisation + final stop
// ---------------------------------------------------------------------------------------------
const PROPER = {
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday',
  saturday: 'Saturday', sunday: 'Sunday', january: 'January', february: 'February', april: 'April', june: 'June',
  july: 'July', august: 'August', september: 'September', october: 'October', november: 'November', december: 'December',
  english: 'English', french: 'French', spanish: 'Spanish', german: 'German', italian: 'Italian', chinese: 'Chinese',
  japanese: 'Japanese', google: 'Google', microsoft: 'Microsoft', linkedin: 'LinkedIn', youtube: 'YouTube',
  github: 'GitHub', javascript: 'JavaScript', typescript: 'TypeScript', iphone: 'iPhone', android: 'Android',
  facebook: 'Facebook', twitter: 'Twitter', amazon: 'Amazon',
};
const ABBREV_BEFORE = /\b(?:e\.g|i\.e|vs|mr|mrs|ms|dr|prof|approx|inc|ltd|fig|cf)\.\s*$/i;

/**
 * Only plain prose paragraphs get a closing full stop. Headings, titles, list items, labels
 * ("Subject: ..."), signatures, code, URLs, e-mail addresses, hashtags and emoji endings are left alone.
 */
function needsFinalStop(t, { isLast }) {
  const words = t.split(/\s+/);
  if (words.length < 6) return false;
  if (/[.!?:;,)"'\u201d\u2019\u2026\]}>|]$/.test(t)) return false; // already punctuated (or a closer / table pipe)
  if (/^\s*(?:[-*\u2022]|\d+[.)]|#{1,6}|>|\|)\s/.test(t)) return false; // list item, markdown heading, quote, table
  if (/^\s*[A-Za-z][\w -]{0,24}:\s/.test(t)) return false; // "Subject: ...", "Note: ..." labels
  if (/[`{}<>=\\]|=>|\s\/\/\s|\w\(.*\)/.test(t)) return false; // code-ish
  const last = words[words.length - 1];
  if (/^(?:https?:\/\/|www\.)|@\w|^[#@]\w|\/\w+\/|\.\w{2,4}$/i.test(last) && /[/@#.]/.test(last)) return false; // URL, e-mail, #tag, @mention, file
  if (/\p{Extended_Pictographic}/u.test(last)) return false;
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length > 3 && letters === letters.toUpperCase()) return false; // SHOUTING / ALL-CAPS headings
  // Title Case line that is not the final paragraph is a heading, not a sentence.
  const content = words.filter((w) => /^[A-Za-z][A-Za-z'-]{3,}$/.test(w));
  if (!isLast && content.length >= 3 && content.filter((w) => /^[A-Z]/.test(w)).length / content.length >= 0.75) return false;
  return true;
}

function fixCapitalization(ctx, text, { finalStop }) {
  text = sub(ctx, text,
    /(^|[.!?]["')\]]*[ \t]+|\n[ \t]*(?:[-*•]\s+|\d+[.)]\s+)?)([a-z])([A-Za-z'’-]*)/g,
    (m, [lead, first, rest], offset, whole) => {
      if (/[A-Z]/.test(rest)) return null; // iPhone, eBay ...
      if (/^(?:https?:|www\.)/i.test(first + rest + whole.slice(offset + m.length, offset + m.length + 8))) return null;
      if (lead.includes('.') && ABBREV_BEFORE.test(whole.slice(0, offset + lead.length))) return null;
      if (/^[A-Za-z]*@/.test(whole.slice(offset + lead.length, offset + lead.length + 30))) return null;
      return { text: `${lead}${first.toUpperCase()}${rest}`, before: first + rest, after: first.toUpperCase() + rest };
    }, 'capitalization', (m, out, [, first, rest]) => `Capitalised "${first + rest}" at the start of a sentence`);

  text = sub(ctx, text, /^((?:hey|hi|hello|dear)\s+)([a-z][a-z'-]*)(?=[,!])/gim,
    (m, [lead, name]) => (/^(?:everyone|everybody|team|all|there|folks|guys|friends)$/.test(name) ? null : { text: `${lead}${cap(name)}`, before: name, after: cap(name) }), 'capitalization',
    (m, out, [, name]) => `Capitalised the name "${name}"`);
  text = sub(ctx, text, new RegExp(`\\b(${Object.keys(PROPER).join('|')})\\b`, 'g'),
    (m) => (PROPER[m] && PROPER[m] !== m ? PROPER[m] : null), 'capitalization', 'Capitalised the proper noun');

  if (finalStop) {
    const lines = text.split('\n');
    const lastBody = lines.reduce((last, l, i) => (l.trim() ? i : last), -1);
    text = lines.map((line, i) => {
      const t = line.trimEnd();
      const nextBlank = i === lines.length - 1 || !lines[i + 1].trim();
      if (!t || !(i === lastBody || nextBlank)) return line;
      if (!needsFinalStop(t, { isLast: i === lastBody })) return line;
      const tail = t.split(/\s+/).slice(-3).join(' ');
      ctx.changes.push({ type: 'punctuation', before: tail, after: `${tail}.`, reason: 'Added the missing full stop at the end of the paragraph' });
      return `${t}.${line.slice(t.length)}`;
    }).join('\n');
  }
  return text;
}

// ---------------------------------------------------------------------------------------------
// 6. silent tidy-up (only cleans up gaps left by our own deletions)
// ---------------------------------------------------------------------------------------------
function tidy(text) {
  return text
    .replace(/(\S)[ \t]{2,}/g, '$1 ')
    .replace(/[ \t]+([,;:!?.])/g, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^,\s*/gm, '')
    .trim();
}

// ---------------------------------------------------------------------------------------------
// language guard: every rule above is English-specific, so non-English text is returned untouched
// (with a notice) instead of being "corrected" into nonsense.
// ---------------------------------------------------------------------------------------------
const EN_STOP = new Set(('the a an and or but if of to in on at by for with from as is are was were be been am i you he she it we they me my our your his her their ' +
  'this that these those there here not no do does did have has had will would can could should may might must just so very too also than then them us what which who how ' +
  'when where why all any some more most about into over after before out up down off again please thanks thank hi hello dear').split(' '));
const NOT_ENGLISH_NOTICE = 'The demo engine only understands English, so this text was left unchanged. Add an ANTHROPIC_API_KEY to rewrite other languages with Claude.';

/** Cheap script + diacritics + stop-word heuristic. Short snippets (under 6 words) are always treated as English. */
export function looksNonEnglish(text) {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length >= 4 && letters.filter((c) => !/\p{Script=Latin}/u.test(c)).length / letters.length > 0.3) return true; // CJK, Cyrillic, Arabic ...
  const words = text.match(/\p{L}[\p{L}'\u2019]*/gu) ?? [];
  if (words.length < 6) return false;
  const stopRatio = words.filter((w) => EN_STOP.has(w.toLowerCase().replace(/\u2019/g, "'"))).length / words.length;
  if (stopRatio >= 0.25) return false; // plainly English, even with a few accented loanwords (café, résumé)
  const latin = words.filter((w) => /^[A-Za-z'\u2019]+$/.test(w));
  if (latin.length / words.length < 0.7) return true; // heavy diacritics (accented languages)
  return words.length >= 8 && stopRatio < 0.1;
}

// ---------------------------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------------------------
/**
 * @param {string} input
 * @param {'formal'|'casual'|'short'|'grammar'} mode
 * @param {{intensity?: 1|2|3, audience?: string}} [opts]
 * @returns {{rewritten: string, changes: {type: string, before: string, after: string, reason: string, count?: number}[], notice?: string}}
 */
export function rewriteDemo(input, mode, opts = {}) {
  if (!MODES.includes(mode)) throw new Error(`Unknown mode "${mode}"`);
  const intensity = [1, 2, 3].includes(opts.intensity) ? opts.intensity : 2;
  const audience = opts.audience || 'general';
  const ctx = { changes: [] };
  let text = input.replace(/\r\n?/g, '\n');
  if (looksNonEnglish(text)) return { rewritten: text.trim(), changes: [], notice: NOT_ENGLISH_NOTICE };

  // formal/short/grammar are "clean" registers: collapse shouting punctuation fully
  const clean = mode !== 'casual';
  text = fixSpelling(ctx, text);
  text = fixGrammar(ctx, text);
  text = fixPunctuation(ctx, text, { collapseMarks: clean, introCommas: mode !== 'casual' });
  if (mode !== 'grammar') text = applyTone(ctx, text, mode, intensity, audience);
  text = tidy(text);
  text = fixCapitalization(ctx, text, { finalStop: mode !== 'casual' });
  text = tidy(text);

  return { rewritten: text, changes: normalizeChanges(ctx.changes, { merge: true }) };
}
