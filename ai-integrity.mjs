// Pure AI input validators extracted without behavior changes from PR #20.
export function tkValidateAiFile(file){
 if(!file||!["image/jpeg","image/png","image/gif","image/webp","application/pdf"].includes(file.type))throw Error("対応していない画像・PDF形式です");
 if(!Number.isFinite(file.size)||file.size<=0||file.size>14*1024*1024)throw Error("14MiB以下の画像・PDFを指定してください");
}
export function tkAiCategoryMap(parsed,count,ids,subcategories){
 if(!Array.isArray(parsed))throw Error("カテゴリ応答が不正です");
 const out=Object.create(null);
 for(const entry of parsed){
  if(!entry||!Number.isInteger(entry.i)||entry.i<1||entry.i>count||!ids.includes(entry.c)||Object.prototype.hasOwnProperty.call(out,entry.i))throw Error("カテゴリ応答が不正です");
  if(subcategories){
   const options=Object.hasOwn(subcategories,entry.c)?subcategories[entry.c]:null;
   const sub=typeof entry.s==="string"&&entry.s&&options&&Object.hasOwn(options,entry.s)?entry.s:"";
   out[entry.i]={cat:entry.c,sub};
  }else out[entry.i]=entry.c;
 }
 return out;
}

// File.type is browser metadata, not proof of the encoded format.
// Only the existing supported binary formats are accepted; never reclassify a
// PDF as an image (or vice versa). The original bytes are sent unchanged.
export async function tkAiFileMediaType(file){
 tkValidateAiFile(file);
 let bytes;
 try{bytes=new Uint8Array(await file.slice(0,16).arrayBuffer());}
 catch{throw Error("ファイルを読み込めませんでした。画像を選び直してください");}
 const at=(offset,signature)=>signature.every((b,i)=>bytes[offset+i]===b);
 const ascii=(offset,s)=>at(offset,[...s].map(c=>c.charCodeAt(0)));
 let actual;
 if(at(0,[255,216,255]))actual="image/jpeg";
 else if(at(0,[137,80,78,71,13,10,26,10]))actual="image/png";
 else if(ascii(0,"GIF87a")||ascii(0,"GIF89a"))actual="image/gif";
 else if(ascii(0,"RIFF")&&ascii(8,"WEBP")&&["VP8 ","VP8L","VP8X"].some(s=>ascii(12,s)))actual="image/webp";
 else if(ascii(0,"%PDF-"))actual="application/pdf";
 if(!actual||(actual==="application/pdf")!==(file.type==="application/pdf"))throw Error("ファイルの実際の形式を確認できません。JPEG・PNG・GIF・WebP・PDFを選び直してください");
 return actual;
}

// Do not expose service responses, image contents, tokens, or raw exceptions.
export function tkAiReadErrorMessage(error,phase){
 if(phase==="file")return "画像・PDFを読み込めませんでした。ファイルを選び直してください。";
 if(phase==="parse"||phase==="apply")return "AIの読み取り結果を明細に変換できませんでした。画像を確認するか、手入力してください。";
 const message=error?.message;
 if(message==="AI機能がOFFです")return "AI機能がOFFです。管理タブで設定を確認してください。";
 if(message==="AI応答の形式が不正または未完了です")return "AIの読み取り結果が不完全でした。レシート全体が鮮明な画像でお試しください。";
 const code=typeof message==="string"&&/^AI通信に失敗しました \(HTTP ([1-5][0-9]{2})\)$/.exec(message);
 if(code){
  const n=Number(code[1]);
  const detail=n===401||n===403?"認証・アクセス設定を確認してください。":n===429?"時間をおいてお試しください。":n>=500?"時間をおいてお試しください。":n===400||n===413?"画像の形式・容量を確認してください。":"通信状態を確認してください。";
  return "AI通信に失敗しました（HTTP "+n+"）。"+detail;
 }
 return "AIへの通信・認証処理に失敗しました。通信状態やログイン状態を確認してください。";
}
