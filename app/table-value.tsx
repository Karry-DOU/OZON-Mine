import type {ReactNode} from 'react';

// Presentation only. Keep raw values (especially zero) intact for sorting and export.
export function tableValue(value:ReactNode) {
  return value==null||value===''||value==='—'?<span className="wb-missing">—</span>:value;
}
