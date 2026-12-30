type TranslatorHandle={translate:(text:string)=>Promise<string>;destroy:()=>void};
type Pair={sourceLanguage:string;targetLanguage:string};
type NativeTranslator={availability:(p:Pair)=>Promise<string>;create:(p:Pair)=>Promise<TranslatorHandle>};
type Detector={detect:(text:string)=>Promise<{detectedLanguage:string;confidence:number}[]>;destroy:()=>void};
type LocalAI={Translator?:NativeTranslator;LanguageDetector?:{availability:()=>Promise<string>;create:()=>Promise<Detector>}};
export async function translateRemaining(words:string[],allowDownload:boolean,signal:AbortSignal,save:(a:string,b:string)=>void){
  const ai=globalThis as LocalAI;
  const pending:{raw:string;language:string}[]=[];
  const handles=new Map<string,TranslatorHandle>();
  let detector:Detector|undefined;
  try{
    if(ai.LanguageDetector&&await ai.LanguageDetector.availability()==='available')detector=await ai.LanguageDetector.create();
    for(const raw of words){
      if(signal.aborted)return;
      let language='';
      try{
        const guess=await detector?.detect(raw);
        language=guess&&guess[0]?.confidence>=0.6?guess[0].detectedLanguage:
          /[іїєґ]/iu.test(raw)?'uk':/\p{Script=Cyrillic}/u.test(raw)?'ru':'';
        if(language&&language!=='zh'&&ai.Translator){
          const pair={sourceLanguage:language,targetLanguage:'zh'};
          const available=await ai.Translator.availability(pair);
          if(available==='available'||(allowDownload&&available==='downloadable')){
            let handle=handles.get(language);
            if(!handle){handle=await ai.Translator.create(pair);handles.set(language,handle);}
            const value=await handle.translate(raw);
            if(value.trim() && value!==raw){if(!signal.aborted)save(raw,value);continue;}
          }
        }
      }catch{/* Another local engine may support this language. */}
      pending.push({raw,language});
    }
  }finally{detector?.destroy();handles.forEach(h=>h.destroy());}
  if(!allowDownload||!pending.length||signal.aborted)return;
  await new Promise<void>((resolve,reject)=>{
    const worker=new Worker('/returns-translate-worker.mjs',{type:'module'});
    const close=()=>{worker.terminate();signal.removeEventListener('abort',abort);};
    const abort=()=>{close();resolve();};
    signal.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>{
      if(data.error){close();reject(Error(data.error));}
      else if(data.done){close();resolve();}
      else if(data.value)save(data.raw,data.value);
    };
    worker.onerror=()=>{close();reject(Error('本机翻译引擎加载失败，请检查网络后重试'));};
    worker.postMessage(pending);
  });
}
