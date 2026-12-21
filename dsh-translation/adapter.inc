const sensitive = /-----BEGIN [^\n]*PRIVATE KEY|(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza)[\w-]{10,}|(?:authorization|bearer|password|passwd|secret|cookie|api[-_ ]?key|token|密码|密钥)["']?\s*(?:[=:]|\s+\S{8,})|[\w+/=-]{40,}|:\/\/[^/\s]+:[^/\s]+@/i;
async function translate({text},signal){
  if(!/[a-z]{2}/i.test(text))return text;
  if(sensitive.test(text))throw Error('protected');
  const res=await fetch('https://edge.microsoft.com/translate/translatetext?to=zh-Hans&isEnterpriseClient=false',{
    method:'POST',headers:{'content-type':'application/json'},credentials:'omit',redirect:'error',
    referrerPolicy:'no-referrer',cache:'no-store',body:JSON.stringify([text]),
    signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])
  });
  if(!res.ok)throw Error('translation failed');
  const value=(await res.json())?.[0]?.translations?.[0]?.text;
  if(typeof value!=='string'||!value.trim())throw Error('invalid result');
  return value;
}
function Body(props){
  const [state,set]=Z.useState(null),[original,toggle]=Z.useState(false),ref=Z.useRef(null);
  Z.useEffect(()=>{
    const job=new ReasoningTranslation({provider:'bing',targetLanguage:'zh'},4000,translate,
      result=>set({...result,source:job.source}));
    ref.current=job;
    return ()=>job.dispose();
  },[]);
  Z.useEffect(()=>{
    ref.current.source=props.markdown;
    ref.current.update(props.markdown,!!props.streaming);
  },[props.markdown,props.streaming]);
  const current=state?.source===props.markdown?state:null;
  const changed=current&&current.text!==props.markdown;
  const button=(label,onClick)=>$.jsx('button',{type:'button',className:'underline',onClick,children:label});
  return $.jsxs('div',{children:[
    $.jsxs('div',{className:'pl-5.5 text-xs flex gap-2',children:[
      current?.failed?'Bing 翻译失败':current?.pending?'Bing 翻译中…':changed?'Bing · 简体中文':props.streaming?'等待完整段落':'',
      changed?button(original?'查看译文':'查看原文',()=>toggle(v=>!v)):null,
      current?.failed?button('重试',()=>ref.current.retry()):null]}),
    changed&&!original?$.jsx('div',{className:'scrollbar-sleek mt-1 max-h-80 overflow-y-auto pl-5.5 text-chat-foreground-faint whitespace-pre-wrap',style:{overflowWrap:'anywhere'},children:current.text}):$.jsx(OrcaOriginalReasoning,props)
  ]});
}
return function Reasoning(props){
  const active=Z.useContext(R6.dshContext);
  return active&&!sensitive.test(props.markdown)?$.jsx(Body,props,props.rowKey):$.jsx(OrcaOriginalReasoning,props);
}
