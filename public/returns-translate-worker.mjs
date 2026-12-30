// A fallback for devices without a built-in Translator. Customer text stays in this worker.
import {pipeline, env} from 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/transformers.min.js';
import {franc} from 'https://esm.sh/franc-min@6.2.0';
env.allowLocalModels=false;
env.backends.onnx.wasm.numThreads=1;
const languages={rus:'ru',ukr:'uk',bel:'be',eng:'en',deu:'de',fra:'fr',spa:'es',ita:'it',por:'pt',pol:'pl',ces:'cs',ron:'ro',nld:'nl',tur:'tr',ara:'ar',hin:'hi',ind:'id',vie:'vi',jpn:'ja',kor:'ko',bul:'bg',kaz:'kk',swe:'sv',fin:'fi',heb:'he',tha:'th'};
function detect(text){
  if(/[ぁ-ヿ]/u.test(text))return 'ja';
  if(/[가-힣]/u.test(text))return 'ko';
  if(/[іїєґ]/iu.test(text))return 'uk';
  if(/\p{Script=Cyrillic}/u.test(text)&&text.length<45)return 'ru';
  const code=languages[franc(text,{minLength:5})];
  return code||(/^[A-Za-z\d\p{P}\s]+$/u.test(text)?'en':null);
}
let model;
self.onmessage=async ({data})=>{
  try {
    model??=await pipeline('translation','Xenova/m2m100_418M',{quantized:true});
    for(const {raw,language} of data){
      const src=language||detect(raw);
      if(!src)throw Error('无法确定原文语种');
      const segments=Array.from(new Intl.Segmenter(src,{granularity:'sentence'}).segment(raw),s=>s.segment);
      const translated=[];
      for(const sentence of segments){
        for(const part of sentence.match(/.{1,320}(?:\s|$)|.{1,320}/gs)||[]){
          const result=await model(part,{src_lang:src,tgt_lang:'zh',max_new_tokens:512});
          if(!result[0]?.translation_text)throw Error('未取得译文');
          translated.push(result[0].translation_text);
        }
      }
      self.postMessage({raw,value:translated.join(' ')});
    }
    self.postMessage({done:true});
  }catch{self.postMessage({error:'本机翻译未完成，请检查模型下载连接后重试。'});}
};
