// Pure AI input validators extracted without behavior changes from PR #20.
export function tkValidateAiFile(file){
 if(!file||!["image/jpeg","image/png","image/gif","image/webp","application/pdf"].includes(file.type))throw Error("対応していない画像・PDF形式です");
 if(!Number.isFinite(file.size)||file.size<=0||file.size>14*1024*1024)throw Error("14MiB以下の画像・PDFを指定してください");
}
export function tkAiCategoryMap(parsed,count,ids){
 if(!Array.isArray(parsed))throw Error("カテゴリ応答が不正です");
 const out=Object.create(null);
 for(const entry of parsed){
  if(!entry||!Number.isInteger(entry.i)||entry.i<1||entry.i>count||!ids.includes(entry.c)||Object.prototype.hasOwnProperty.call(out,entry.i))throw Error("カテゴリ応答が不正です");
  out[entry.i]=entry.c;
 }
 return out;
}
