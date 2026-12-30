'use client';

import {useEffect,useState} from 'react';
import {Sun,Moon} from 'lucide-react';

export function AppearanceSwitch(){
  const [theme,setTheme]=useState<'light'|'dark'>('light');
  useEffect(()=>{
    let saved='light';
    try{saved=localStorage.getItem('kroom:theme')||'light';}catch{}
    const value=saved==='dark'?'dark':'light';
    setTheme(value);
    document.documentElement.dataset.theme=value;
    document.documentElement.dataset.material='solid';
  },[]);
  return <div className="appearance-controls">
    <button className="theme-switch" type="button" aria-label={theme==='light'?'切换为夜间模式':'切换为日间模式'} title={theme==='light'?'切换为夜间模式':'切换为日间模式'} onClick={()=>{
      const next=theme==='light'?'dark':'light';
      setTheme(next);
      document.documentElement.dataset.theme=next;
      try{localStorage.setItem('kroom:theme',next);}catch{}
    }}>{theme==='light'?<Sun size={18}/>:<Moon size={18}/>}<span>{theme==='light'?'日间模式':'夜间模式'}</span><small>切换</small></button>
  </div>;
}
