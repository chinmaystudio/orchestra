import {PNG} from 'pngjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../../',import.meta.url)), dir=path.join(root,'tests/.artifacts/visual');
const ref=PNG.sync.read(await readFile(path.join(root,'.reference/Orchestra-UI.png')));
assert.equal(ref.width,1774); assert.equal(ref.height,887); await mkdir(dir,{recursive:true});
const result={method:'Original pixels, 1x viewport. RGB absolute error 0-255; changed ratio uses max channel difference >24. These numbers are descriptive, not a pass claim. Compare the rendered files.',cases:[]};
for(const [name,offset,width] of [['desktop-light',0,1333],['mobile-dark',1333,441]]){
 const actual=PNG.sync.read(await readFile(path.join(dir,name+'.png'))); assert.equal(actual.width,width);assert.equal(actual.height,887);
 const height=actual.height, diff=new PNG({width,height}), board=new PNG({width:2*width,height});
 let absolute=0, changed=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const ri=4*(y*ref.width+x+offset), ai=4*(y*width+x), bi=4*(y*board.width+x);let m=0;
   for(let c=0;c<3;c++){ const d=Math.abs(actual.data[ai+c]-ref.data[ri+c]); absolute+=d; m=Math.max(m,d);
     board.data[bi+c]=ref.data[ri+c];board.data[bi+4*width+c]=actual.data[ai+c]; }
   const flagged=m>24; if(flagged)changed++;diff.data[ai]=flagged?218:247;diff.data[ai+1]=flagged?63:247;diff.data[ai+2]=flagged?61:247;diff.data[ai+3]=255;board.data[bi+3]=255;board.data[bi+4*width+3]=255;
 }
 result.cases.push({name,width,height,meanAbsoluteChannelDifference:Number((absolute/(width*height*3)).toFixed(3)),changedPixelPct:Number((changed/(width*height)*100).toFixed(3))});
 await writeFile(path.join(dir,name+'-diff.png'),PNG.sync.write(diff));
 await writeFile(path.join(dir,name+'-reference-left-actual-right.png'),PNG.sync.write(board));
}
await writeFile(path.join(dir,'comparison.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));