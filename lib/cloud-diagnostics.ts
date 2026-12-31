// Only show scalar business fields. Never serialize a response, request or headers.
const sensitive=/api[\s_-]*key|client[\s_-]*id|cookie|authorization|bearer|token|secret|password|credential|session[\s_-]*id|(?:key|signature)\s*[=:]|eyJ[\w-]+\.[\w-]+\./i;
const hidden='[redacted]';

export function safeField(value:unknown){
 if(typeof value==='number')return value;
 if(typeof value!=='string')return '';
 return sensitive.test(value)?hidden:value.replace(/[\r\n\t]/g,' ');
}

export function amountPreview(value:unknown):string{
 if(typeof value==='string'&&sensitive.test(value))return hidden;
 if(value&&typeof value==='object'){
  if(Array.isArray(value))return value.length?hidden:'[]';
  if(Object.keys(value).some(key=>sensitive.test(key)))return hidden;
  if(!('amount' in value))return '{}';
  // Ignore unrelated metadata even when the price object is malformed.
  const amount=value.amount;
  if(amount!==null&&typeof amount==='object')return hidden;
  return ('{"amount":'+amountPreview(amount)+'}').slice(0,80);
 }
 if(typeof value==='number'&&!Number.isFinite(value))return String(value);
 if(typeof value==='bigint')return String(value).slice(0,80);
 return (JSON.stringify(value)??'undefined').slice(0,80);
}

// JSON parser errors can include fragments of the upstream response.
export function syncReason(error:unknown){
 if(error instanceof SyntaxError)return '响应不是有效 JSON';
 if(error instanceof TypeError)return '响应数据结构异常';
 if(!(error instanceof Error)||!error.message)return '请求异常';
 const message=error.message;
 if(sensitive.test(message)){
  const path=message.match(/^\/v\d+\/[\w/-]+(?:：HTTP \d{3})?/);
  return (path?path[0]+' · ':'')+'请求异常（敏感信息已隐藏）';
 }
 return message.replace(/[\r\n\t]/g,' ');
}
