import { useEffect, type ReactNode } from 'react';

/** Older preferences remain on the device. They no longer change the application palette. */
export function SubjectThemeProvider({ children }: {children:ReactNode}) {
  useEffect(()=>{
    try {
      const key='study-tracker:theme';
      const old=localStorage.getItem(key);
      if(old && !['light','dark','system'].includes(old)) localStorage.setItem(key,'system');
    } catch { /* The first-paint and runtime fallbacks both use the device setting. */ }
  },[]);
  return <>{children}</>;
}
