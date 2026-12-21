import { expect, it } from 'vitest';
import { getFallbackColor } from '../catalogueUiIds';

function luminance(rgb:number[]){
  return rgb.reduce((sum,channel,i)=>{
    const c=channel/255;
    return sum+[0.2126,0.7152,0.0722][i]*(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
  },0);
}

function accent(color:string){
  const [hue,saturation,lightness]=color.match(/\d+/g)!.map(Number);
  const l=lightness/100,a=saturation/100*Math.min(l,1-l);
  return [0,8,4].map(n=>{
    const k=(n+hue/30)%12;
    return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1))));
  });
}

it('keeps all catalogue and custom markers above 3:1 on light and dark card and menu surfaces',()=>{
  const colors=new Set(['math','physics','it',...Array.from({length:100},(_,i)=>'custom-'+i)].map(getFallbackColor));
  expect(colors.size).toBe(12);
  for(const color of colors){
    const rgb=accent(color);
    const bright=rgb.map(c=>Math.min(255,Math.round(c*1.5)));
    expect((luminance([226,229,233])+0.05)/(luminance(rgb)+0.05),color).toBeGreaterThanOrEqual(3);
    expect((luminance(bright)+0.05)/(luminance([27,37,54])+0.05),color).toBeGreaterThanOrEqual(3);
  }
});
