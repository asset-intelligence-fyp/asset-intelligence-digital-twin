import fs from 'node:fs';
const inventory=JSON.parse(fs.readFileSync(new URL('../shared/confirmedSensorInventory.json',import.meta.url),'utf8'));
export const externalRain=Object.freeze(inventory.external_rain);
export const EXTERNAL_SCOPE='external';
export function isExternalQuestion(question){
 return /\bRAIN-EXT-01\b|\bEXT-01\b|\b(?:external|outdoor)\s+(?:rain(?:fall)?|weather|sensor|station)\b|\b(?:rainfall|rain)\s+(?:sensor|rate|reading)\b/i.test(String(question));
}
export function verifyWeatherMetadata(w){
 for(const [key,value] of Object.entries(externalRain))if(w[key]!==undefined&&w[key]!==value)throw Error('Invalid external weather metadata: '+key);
 return {...externalRain};
}
