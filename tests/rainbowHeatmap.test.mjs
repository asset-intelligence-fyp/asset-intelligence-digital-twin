import test from 'node:test';
import assert from 'node:assert/strict';
import {rainbowScore,buildRainbowBands,rainbowMaterialColours} from '../src/viewer/rainbowHeatmap.js';
import {buildFloorHeatmapGrid} from '../src/viewer/heatmapField.js';
const alarm={x:5,z:5,score:1,abnormal:true,code:'alarm',guid:'a'};
const normal={x:5,z:5,score:0,abnormal:false,code:'normal',guid:'n'};
test('red peak is not diluted; continuous outward falloff',()=>{
 assert.equal(rainbowScore(5,5,[alarm,normal]),1);
 const scores=[0,2,4,6,8,15].map(d=>rainbowScore(5+d,5,[alarm,normal]));
 assert.ok(scores.every((s,i)=>!i||s<scores[i-1]));
 assert.ok(scores[2]>.5&&scores[3]<.5&&scores[5]<.05);
 assert.ok(rainbowScore(5,5,[normal])<.05);assert.equal(rainbowScore(5,5,[]),null);
});
test('continuous gradient fills original triangles only; all colour bands present',()=>{
 const g=buildFloorHeatmapGrid([[0,60,0,20,60.2,12]],60,{cellSize:.6,offset:.10});
 const b=buildRainbowBands(g,[alarm,normal],{},60,'status');
 assert.ok(b.length>=30);assert.equal(b.at(-1).index,47);assert.ok(b[0].index<3);
 let area=0;
 for(const band of b)for(let i=0;i<band.positions.length;i+=9){
  const p=band.positions.slice(i,i+9);
  for(let j=0;j<9;j+=3){assert.ok(p[j]>=-1e-6&&p[j]<=20+1e-6);assert.ok(p[j+2]>=-1e-6&&p[j+2]<=12+1e-6);assert.ok(Math.abs(p[j+1]-60.1)<1e-6)}
  area+=Math.abs((p[3]-p[0])*(p[8]-p[2])-(p[5]-p[2])*(p[6]-p[0]))/2;
 }
 assert.ok(Math.abs(area-240)<.01);assert.deepEqual(buildRainbowBands(g,[],{},60,'status'),[]);
});
test('material palette goes from green to yellow to saturated red',()=>{
 const c=rainbowMaterialColours();assert.ok(c[0][1]>c[0][0]);assert.ok(c[24][0]>.9&&c[24][1]>.7);assert.ok(c.at(-1)[0]>.95&&c.at(-1)[1]<.1);
});
