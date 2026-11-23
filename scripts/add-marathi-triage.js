const fs = require('fs');
const file = 'src/lib/triage-rules.ts';
let content = fs.readFileSync(file, 'utf8');

const mrEmergency = `  mr: "कृपया त्वरित जवळच्या रुग्णालयात किंवा डॉक्टरांकडे जा, किंवा 108 / 112 वर कॉल करा. तुमच्या डॉक्टरांनाही कळवले आहे.",\n};`;
const mrSelfHarm = `  mr: "कृपया आत्ताच कोणाशी तरी बोला. टेली-मानस 14416 किंवा 112 वर कॉल करा. तुमच्या डॉक्टरांनाही कळवले आहे.",\n};`;
const mrAmber = `  mr: "मी तुमच्या डॉक्टरांना कळवले आहे. ते तुम्हाला उत्तर देतील. तुमची तब्येत जास्त बिघडल्यास ताबडतोब जवळच्या डॉक्टरांकडे जा किंवा 108 वर कॉल करा.",\n};`;
const mrStable = `  mr: "तुमचे रीडिंग स्थिर दिसत आहेत. डॉक्टरांच्या सल्ल्यानुसार औषधे घेत राहा.",\n};`;

// Replace closing bracket of FIXED_EMERGENCY_MESSAGES
content = content.replace(/(export const FIXED_EMERGENCY_MESSAGES: Record<string, string> = {[\s\S]*?)(};)/, (match, p1) => {
  if (p1.includes('mr:')) return match;
  return p1 + mrEmergency;
});

// Replace closing bracket of FIXED_SELF_HARM_MESSAGES
content = content.replace(/(export const FIXED_SELF_HARM_MESSAGES: Record<string, string> = {[\s\S]*?)(};)/, (match, p1) => {
  if (p1.includes('mr:')) return match;
  return p1 + mrSelfHarm;
});

// Replace closing bracket of FIXED_AMBER_MESSAGES
content = content.replace(/(export const FIXED_AMBER_MESSAGES: Record<string, string> = {[\s\S]*?)(};)/, (match, p1) => {
  if (p1.includes('mr:')) return match;
  return p1 + mrAmber;
});

// Replace closing bracket of FIXED_STABLE_MESSAGES
content = content.replace(/(export const FIXED_STABLE_MESSAGES: Record<string, string> = {[\s\S]*?)(};)/, (match, p1) => {
  if (p1.includes('mr:')) return match;
  return p1 + mrStable;
});

fs.writeFileSync(file, content, 'utf8');
console.log('Successfully updated Marathi messages in triage-rules.ts');
