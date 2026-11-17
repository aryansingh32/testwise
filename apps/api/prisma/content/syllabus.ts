import type { GenQ } from './core';

/**
 * Maps each question template to its chapter in the Indian school syllabi. Chapter names follow the NCERT (CBSE)
 * textbooks; `ICSE` marks chapters that are also taught under the CISCE (ICSE / ISC) curriculum, `ICSE_ONLY` chapters
 * that appear only there. Hand-written fact sets cover several chapters, so they carry a unit-level label.
 */
type Boards = 'both' | 'icse';
const both = (en: string, hi?: string): [string, string | undefined, Boards] => [en, hi, 'both'];
const icse = (en: string, hi?: string): [string, string | undefined, Boards] => [en, hi, 'icse'];

export const CHAPTER: Record<string, [string, string | undefined, Boards]> = {
  // Class 8 mathematics
  C8SQRT: both('Squares, Cubes and Their Roots', 'वर्ग, घन और उनके मूल'), C8CBRT: both('Squares, Cubes and Their Roots', 'वर्ग, घन और उनके मूल'),
  C8LIN: both('Linear Equations in One Variable', 'एक चर वाले रैखिक समीकरण'), C8EXP: both('Exponents and Powers', 'घातांक और घात'),
  C8TRAP: both('Mensuration', 'क्षेत्रमिति'), C8CUBOID: both('Mensuration', 'क्षेत्रमिति'), C8EXPAND: both('Algebraic Expressions and Identities', 'बीजीय व्यंजक और सर्वसमिकाएँ'),
  C8PROB: both('Data Handling and Probability', 'आँकड़ों का प्रबंधन और प्रायिकता'), C8CI: both('Comparing Quantities (Compound Interest)', 'राशियों की तुलना (चक्रवृद्धि ब्याज)'),
  // Class 9 mathematics
  C9SYS: both('Linear Equations in Two Variables', 'दो चरों वाले रैखिक समीकरण'), C9POLY: both('Polynomials', 'बहुपद'), C9IDENT: both('Polynomials', 'बहुपद'),
  C9QUAD: both('Coordinate Geometry', 'निर्देशांक ज्यामिति'), C9HERON: both("Heron's Formula", 'हीरोन का सूत्र'), C9SPHERE: both('Surface Areas and Volumes', 'पृष्ठीय क्षेत्रफल और आयतन'),
  C9ANG: both('Triangles and Angles', 'त्रिभुज और कोण'), C9MEAN: both('Statistics', 'सांख्यिकी'), C9LOG: icse('Logarithms'),
  // Class 10 mathematics
  C10QSUM: both('Quadratic Equations', 'द्विघात समीकरण'), C10DISC: both('Quadratic Equations', 'द्विघात समीकरण'), C10APN: both('Arithmetic Progressions', 'समांतर श्रेढ़ी'), C10APS: both('Arithmetic Progressions', 'समांतर श्रेढ़ी'),
  C10DIST: both('Coordinate Geometry', 'निर्देशांक ज्यामिति'), C10MID: both('Coordinate Geometry', 'निर्देशांक ज्यामिति'), C10SECT: both('Coordinate Geometry', 'निर्देशांक ज्यामिति'),
  C10LADDER: both('Triangles', 'त्रिभुज'), C10SIM: both('Triangles', 'त्रिभुज'), C10CONE: both('Surface Areas and Volumes', 'पृष्ठीय क्षेत्रफल और आयतन'),
  C10GST: icse('Goods and Services Tax (GST)'), C10SHARE: icse('Shares and Dividends'), C10RD: icse('Banking (Recurring Deposit)'),
  // Class 11 mathematics
  C11SET: both('Sets', 'समुच्चय'), C11PERM: both('Permutations and Combinations', 'क्रमचय और संचय'), C11GP: both('Sequences and Series', 'अनुक्रम और श्रेणी'), C11SLOPE: both('Straight Lines', 'सरल रेखाएँ'),
  C11MOD: both('Complex Numbers and Quadratic Equations', 'सम्मिश्र संख्याएँ और द्विघात समीकरण'), C11LIM: both('Limits and Derivatives', 'सीमा और अवकलज'), C11PAR: both('Conic Sections', 'शंकु परिच्छेद'),
  // Class 12 mathematics
  C12DET2: both('Determinants', 'सारणिक'), C12DET3: both('Determinants', 'सारणिक'), C12ADJ: both('Determinants', 'सारणिक'), C12DER: both('Continuity and Differentiability', 'सांतत्य और अवकलनीयता'),
  C12INT: both('Integrals', 'समाकलन'), C12MAT: both('Matrices', 'आव्यूह'), C12COND: both('Probability', 'प्रायिकता'), C12BIN: both('Probability', 'प्रायिकता'), C12DOT: both('Vector Algebra', 'सदिश बीजगणित'),
  // Physics
  C9SPEED: both('Motion', 'गति'), C9ACC: both('Motion', 'गति'), C9FORCE: both('Force and Laws of Motion', 'बल तथा गति के नियम'), C9DENS: icse('Matter (Density)'),
  C9KE: both('Work and Energy', 'कार्य तथा ऊर्जा'), C9PE: both('Work and Energy', 'कार्य तथा ऊर्जा'),
  C10OHM: both('Electricity', 'विद्युत'), C10PAR: both('Electricity', 'विद्युत'), C10POWER: both('Electricity', 'विद्युत'),
  C11STOP: both('Motion in a Straight Line', 'सरल रेखा में गति'), C11PROJ: both('Motion in a Plane', 'समतल में गति'), C11COLL: both('Work, Energy and Power (Collisions)', 'कार्य, ऊर्जा और शक्ति'), C11WAVE: both('Waves', 'तरंगें'),
  C12CAP: both('Electrostatic Potential and Capacitance', 'स्थिरवैद्युत विभव तथा धारिता'), C12LENS: both('Ray Optics and Optical Instruments', 'किरण प्रकाशिकी'), C12HALF: both('Nuclei', 'नाभिक'),
  // Chemistry
  C11MOLE: both('Some Basic Concepts of Chemistry', 'रसायन विज्ञान की कुछ मूल अवधारणाएँ'), C11MOLAR: both('Some Basic Concepts of Chemistry', 'रसायन विज्ञान की कुछ मूल अवधारणाएँ'),
  C11MASSPCT: both('Some Basic Concepts of Chemistry', 'रसायन विज्ञान की कुछ मूल अवधारणाएँ'), C10PH: both('Acids, Bases and Salts', 'अम्ल, क्षारक एवं लवण'), C9ATOM: both('Structure of the Atom', 'परमाणु की संरचना'),
  // Unit-level fact sets
  C8BIO: both('Cell Structure and Functions; Life Processes', 'कोशिका संरचना और कार्य'), C9BIO: both('The Fundamental Unit of Life and Tissues', 'जीवन की मौलिक इकाई और ऊतक'),
  C10BIO: both('Life Processes, Control and Heredity', 'जैव प्रक्रम, नियंत्रण और आनुवंशिकता'), C11BIO: both('Cell and Plant Physiology', 'कोशिका और पादप कार्यिकी'), C12BIO: both('Genetics, Biotechnology and Ecology', 'आनुवंशिकी, जैव प्रौद्योगिकी और पारिस्थितिकी'),
  C8CHEM: both('Materials and Chemical Reactions', 'पदार्थ और रासायनिक अभिक्रियाएँ'), C10CHEM: both('Acids, Metals and Carbon Compounds', 'अम्ल, धातु और कार्बन यौगिक'),
  C11CHEM: both('Structure of Atom, Bonding and Equilibrium', 'परमाणु संरचना, आबंधन और साम्य'), C12CHEM: both('Electrochemistry, Polymers and Organic Chemistry', 'विद्युत रसायन, बहुलक और कार्बनिक रसायन'),
  C9PHY: both('Motion, Force and Sound', 'गति, बल और ध्वनि'), C10PHY: both('Light and Electricity', 'प्रकाश और विद्युत'), C11PHY: both('Mechanics and Thermodynamics', 'यांत्रिकी और ऊष्मागतिकी'), C12PHY: both('Electromagnetism, Optics and Modern Physics', 'विद्युतचुंबकत्व, प्रकाशिकी और आधुनिक भौतिकी'),
  // Figure questions
  FIGHYP: both('Triangles and Pythagoras Theorem', 'त्रिभुज और पाइथागोरस प्रमेय'), FIGTRI: both('Triangles and Angles', 'त्रिभुज और कोण'), FIGCIRC: both('Areas Related to Circles', 'वृत्तों से संबंधित क्षेत्रफल'),
  FIGDIAM: both('Areas Related to Circles', 'वृत्तों से संबंधित क्षेत्रफल'), FIGDIAG: both('Quadrilaterals and Pythagoras Theorem', 'चतुर्भुज और पाइथागोरस प्रमेय'), FIGPAR: both('Lines and Angles', 'रेखाएँ और कोण'),
};

export const slug = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The template id inside a generated key, e.g. MATH-C10APN-004 → C10APN. */
export const tplOf = (q: GenQ) => q.key.split('-')[1];

/** Re-label a question with its syllabus chapter and board tags. Questions without a chapter (competitive exams) pass through. */
export function applySyllabus(q: GenQ): GenQ {
  const ch = CHAPTER[tplOf(q)];
  if (!ch || !q.classLevel) return q;
  const [en, hi, boards] = ch;
  return {
    ...q,
    topic: [slug(en), en, hi ?? en],
    tags: [...new Set([...q.tags, ...(boards === 'both' ? ['CBSE', 'ICSE'] : ['ICSE']), `Class ${q.classLevel}`, en])],
  };
}

export const boardLabel = (qs: GenQ[]) => (qs.every((q) => q.tags.includes('ICSE') && !q.tags.includes('CBSE')) ? 'ICSE' : 'CBSE & ICSE');
