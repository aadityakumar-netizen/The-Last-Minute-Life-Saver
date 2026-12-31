import { test } from "node:test";
import assert from "node:assert/strict";
import { planningTasks, localPriorities, localSchedule, validPriorities, validSchedule, validBlueprint, validChat, boundedJson } from "../backend/planning.js";
import { habitStreak, completionCycle, localDateTime } from "../src/utils/localDates.js";
const tasks=planningTasks([
  {id:"a",title:"Long assignment",dueDate:"2026-12-31T10:00:00Z",importance:"high",estimatedTime:135},
  {id:"b",title:"Short review",dueDate:"2027-01-02T10:00:00Z",importance:"normal",estimatedTime:15}
])!;
test("planning rejects malformed input and duplicate IDs",()=>{
  assert.equal(planningTasks([null]),null);
  assert.equal(planningTasks([{...tasks[0],estimatedTime:-1}]),null);
  assert.equal(planningTasks([tasks[0],tasks[0]]),null);
  assert.deepEqual(planningTasks([{...tasks[0],completed:true}]),[]);
});
test("priorities cover each task exactly once and validate scores",()=>{
  const data=localPriorities(tasks,Date.parse("2026-12-30T00:00Z"));
  assert.equal(data.prioritizedTasks[0].id,"a");
  assert.ok(validPriorities(data,tasks));
  assert.equal(validPriorities({...data,prioritizedTasks:[data.prioritizedTasks[0],data.prioritizedTasks[0]]},tasks),false);
});
test("local scheduler preserves long task minutes and does not overlap",()=>{
  const data=localSchedule(tasks,0,4);
  assert.ok(validSchedule(data,tasks,0,4));
  assert.equal(data.timeBlocks[0].time,"00:00");
  assert.equal(data.timeBlocks.filter(b=>b.taskId==="a").reduce((n,b)=>n+b.duration,0),135);
  assert.equal(data.timeBlocks.filter(b=>b.taskId==="b").reduce((n,b)=>n+b.duration,0),15);
  const constrained=localSchedule(tasks,9,10);
  assert.ok(validSchedule(constrained,tasks,9,10));
  assert.match(constrained.scheduleInsight,/90 task minutes/);
  assert.equal(validSchedule({...data,timeBlocks:[{...data.timeBlocks[0],time:"23:59"}]},tasks,0,4),false);
});
test("invalid study and chat provider data falls back",()=>{
  assert.equal(validBlueprint({error:"bad"},false,1,60),false);
  assert.equal(validBlueprint({subjectName:"DSA",styleOverview:"Learn",milestones:["Review"],sessions:[{type:"study",duration:60,time:"0-60",focusTopic:"Arrays",activeTechnique:"Practice"}]},false,1,60),true);
  assert.equal(validChat({reply:"ok",action:"add_task",taskData:{title:"Task",estimatedTime:0}},tasks),false);
  assert.equal(validChat({reply:"ok",action:"focus_task",taskId:"unknown"},tasks),false);
});
test("bounded provider request handles valid JSON, malformed JSON and a timeout",async()=>{
  assert.deepEqual(await boundedJson(async()=> '{"ok":true}',100),{ok:true});
  await assert.rejects(boundedJson(async()=> 'bad',100));
  let aborted=false;
  await assert.rejects(boundedJson(signal=>new Promise(()=>{signal.addEventListener("abort",()=>aborted=true)}),10),/timeout/);
  assert.equal(aborted,true);
});
test("daily and weekly habit streaks reset after missed cycles",()=>{
  assert.equal(habitStreak(["2026-12-29","2026-12-30","2026-12-31"],"daily","2026-12-31"),3);
  assert.equal(habitStreak(["2026-12-27","2026-12-28"],"daily","2026-12-31"),0);
  assert.equal(habitStreak(["2026-12-22","2026-12-28","2026-12-30"],"weekly","2026-12-31"),2);
  assert.equal(completionCycle("2026-12-28","weekly"),completionCycle("2027-01-03","weekly"));
  const local = new Date(2026,11,31,0,30);
  assert.equal(localDateTime(local),"2026-12-31T00:30");
});
