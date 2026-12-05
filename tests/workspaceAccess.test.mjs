import test from 'node:test';
import assert from 'node:assert/strict';
import {isAdministrator,canNavigate,workspacePage} from '../src/services/workspaceAccess.js';
const admin={authenticated:true,role:'admin'},viewer={authenticated:true,role:'viewer'},guest={authenticated:false,role:null};
test('administrator is confined to administration for every facility page',()=>{
 for(const p of ['overview','assets','analytics','events','sensors','simulator','assistant','status','guide','monitoring','announcements','database']){
  assert.equal(workspacePage(admin,p),'database');assert.equal(canNavigate(admin,p),p==='database');
 }
});
test('viewer and guest never enter the admin workspace',()=>{
 for(const s of [viewer,guest,{authenticated:false,role:'admin'}]){
  assert.equal(isAdministrator(s),false);assert.equal(canNavigate(s,'database'),false);assert.equal(workspacePage(s,'database'),'overview');assert.equal(workspacePage(s,'assets'),'assets');
 }
});
