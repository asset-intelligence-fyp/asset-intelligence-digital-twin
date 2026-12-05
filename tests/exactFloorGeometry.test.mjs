import test from 'node:test';
import assert from 'node:assert/strict';
import {buildExactSlabGrid,readWorldGeometry} from '../src/viewer/exactFloorGeometry.js';
const rad=31*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
const rotate=(x,z)=>[25+x*c-z*s,-40+x*s+z*c];
const inverse=(x,z)=>[(x-25)*c+(z+40)*s,-(x-25)*s+(z+40)*c];
const rect=(x0,z0,x1,z1,y)=>({positions:[[x0,z0],[x1,z0],[x1,z1],[x0,z1]].flatMap(([x,z])=>{const [a,b]=rotate(x,z);return [a,y,b]}),indices:[0,1,2,0,2,3]});
const area=g=>{let a=0;for(let i=0;i<g.indices.length;i+=3){const [u,v,w]=g.indices.slice(i,i+3).map(k=>g.positions.slice(k*3,k*3+3));a+=Math.abs((v[0]-u[0])*(w[2]-u[2])-(v[2]-u[2])*(w[0]-u[0]))/2}return a};
test('rotated building: no exterior AABB corners or angle guess',()=>{
 const slab=rect(-5,-5,25,15,60),facade=rect(0,0,20,10,62);
 const g=buildExactSlabGrid([slab],[facade],60,{inset:0});
 assert.equal(g.source,'xkt-world-slab-triangles');assert.ok(g.cellCount>100);assert.ok(Math.abs(area(g)-200)<1e-6);
 for(let i=0;i<g.positions.length;i+=3){const [x,z]=inverse(g.positions[i],g.positions[i+2]);assert.ok(x>=-1e-6&&x<=20+1e-6&&z>=-1e-6&&z<=10+1e-6);assert.equal(g.positions[i+1],60.1)}
});
test('slab recess remains empty and other floors are excluded',()=>{
 const g=buildExactSlabGrid([rect(0,0,20,5,60),rect(0,5,8,10,60),rect(0,0,20,10,64)],[rect(0,0,20,10,62)],60,{inset:0});
 assert.ok(Math.abs(area(g)-140)<1e-6);
 for(let i=0;i<g.positions.length;i+=3){const [x,z]=inverse(g.positions[i],g.positions[i+2]);assert.ok(x<=8+1e-6||z<=5+1e-6)}
});
test('no fabricated full-floor geometry if facade or mesh is missing',()=>{
 assert.equal(buildExactSlabGrid([rect(0,0,20,10,60)],[],60).indices.length,0);
 assert.equal(buildExactSlabGrid([],[rect(0,0,20,10,60)],60).indices.length,0);
});
test('reject geometry that is not in the actual xeokit world coordinates',()=>{
 const p=[0,60,0,10,60,0,10,60,10],data={positions:p,indices:[0,1,2]};
 assert.ok(readWorldGeometry({aabb:[0,60,0,10,60,10],getGeometryData:()=>data}));
 assert.equal(readWorldGeometry({aabb:[100,60,100,110,60,110],getGeometryData:()=>data}),null);
});
