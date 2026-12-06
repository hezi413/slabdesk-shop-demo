import createCardLanguages from '../../dist/card-language.js';
import definitions from '../../dist/card-languages.json' with {type:'json'};
export const languages=createCardLanguages(definitions);
