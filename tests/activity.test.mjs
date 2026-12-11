import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {beginActivity,getActivitySnapshot,isInteractionLocked,subscribeActivity,LOADING_DELAY_MS} from '../src/client/activity.ts';
import {menuDirection} from '../src/client/navigation.ts';

test('fast reads never show progress or lock input; completion has no artificial delay',async()=>{
  const end=beginActivity();
  assert.equal(getActivitySnapshot().visible,false);assert.equal(isInteractionLocked(),false);
  end();assert.equal(getActivitySnapshot().busy,false);
  await delay(LOADING_DELAY_MS+30);
  assert.equal(getActivitySnapshot().visible,false,'A completed read must cancel its reveal timer');
});

test('slow overlapping work delays progress but locks only commands/downloads',async()=>{
  let notifications=0;const unsubscribe=subscribeActivity(()=>notifications++);
  const first=beginActivity(),second=beginActivity('command'),download=beginActivity('download');
  assert.deepEqual(getActivitySnapshot(),{busy:true,visible:false,locked:true,requests:3,commands:1});
  await delay(LOADING_DELAY_MS+30);assert.equal(getActivitySnapshot().visible,true);
  second();download();assert.equal(isInteractionLocked(),false,'An outstanding read must not prolong a completed command lock');
  assert.equal(getActivitySnapshot().visible,true);
  first();first();assert.deepEqual(getActivitySnapshot(),{busy:false,visible:false,locked:false,requests:0,commands:0});
  const next=beginActivity('command');assert.equal(getActivitySnapshot().visible,false);assert.equal(isInteractionLocked(),true);
  next();assert.equal(isInteractionLocked(),false,'Fast commands unlock immediately');
  unsubscribe();assert.ok(notifications>=7);
});

test('menu direction follows sidebar order and keeps distributor detail in its parent menu',()=>{
  assert.equal(menuDirection('/','/settings'),1);
  assert.equal(menuDirection('/users','/reports'),-1);
  assert.equal(menuDirection('/distributors/example','/distributors'),0);
  assert.equal(menuDirection('/jobs','/jobs'),0);
  assert.equal(menuDirection('/reports?csi=present','/reports?csi=missing'),0);
  assert.equal(menuDirection('/unknown','/reports'),0);
});
