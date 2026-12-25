import assert from 'node:assert/strict';
import test from 'node:test';
import { captureBounds, visiblePdfPage } from '../src/utils/pdfViewport.ts';

test('PDF page lookup agrees with a full scan across mixed sizes, gaps and fractional ties', () => {
  let top = 16, reads = 0;
  const heights = [500, 640, 119, 81.5, 256, 312.75, 1000];
  const rects = Array.from({length: 1000}, (_, i) => {
    const rect = {top, bottom:top+heights[i % heights.length]};
    top = rect.bottom+24;
    return rect;
  });
  const pages = new Map(rects.map((r,i) => [i+1, {getBoundingClientRect:()=>{reads++;return r;}}]));
  for(let y=-15;y<top+200;y+=111.75) {
    const bottom = y+800;
    let best=null, max=0, distance=Infinity;
    rects.forEach((r,i)=>{
      const n = Math.min(r.bottom,bottom)-Math.max(r.top,y);
      const d = Math.abs((r.bottom+r.top-bottom-y)/2);
      if(n>max+0.5 || (n>0 && Math.abs(n-max)<=0.5 && d<distance)){
        best=i+1;max=n;distance=d;
      }
    });
    reads=0;
    assert.equal(visiblePdfPage(pages,{top:y,bottom}),best);
    assert.ok(reads<=18);
  }
  assert.equal(visiblePdfPage(pages,{top:516,bottom:540}),null);
  assert.equal(visiblePdfPage(new Map(),{top:0,bottom:500}),null);
  pages.delete(1);
  assert.equal(visiblePdfPage(pages,{top:500,bottom:1300}),2);
});

test('cropping clamps reversed and off-page pointer endpoints before scaling',()=>{
  assert.deepEqual(captureBounds(82,77,-44,-65,100,90),{left:0,top:0,width:82,height:77});
  assert.deepEqual(captureBounds(90,80,145,138,100,90),{left:90,top:80,width:10,height:10});
});
