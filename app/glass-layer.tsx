'use client';

import {useEffect,useState} from 'react';
import {Sun,Moon} from 'lucide-react';

export function AppearanceSwitch(){
  const [theme,setTheme]=useState<'light'|'dark'>(()=>{
    try{return localStorage.getItem('kroom:theme')==='dark'?'dark':'light'}catch{return 'light'}
  });
  useEffect(()=>{
    document.documentElement.dataset.theme=theme;
    document.documentElement.dataset.material='solid';
  },[theme]);
  return <div className="appearance-controls">
    <button className="theme-switch" type="button" aria-label={theme==='light'?'切换为夜间模式':'切换为日间模式'} title={theme==='light'?'切换为夜间模式':'切换为日间模式'} onClick={()=>{
      const next=theme==='light'?'dark':'light';
      setTheme(next);
      document.documentElement.dataset.theme=next;
      try{localStorage.setItem('kroom:theme',next);}catch{/* Storage may be disabled. Keep the in-memory preference or default. */}
    }}>{theme==='light'?<Sun size={18}/>:<Moon size={18}/>}<span>{theme==='light'?'日间模式':'夜间模式'}</span><small>切换</small></button>
  </div>;
}
