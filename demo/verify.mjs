import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

async function request(route,token,body,method=body?"POST":"GET",expected=200) {
  const headers={"Content-Type":"application/json"};
  if(token) headers.Authorization="Bearer "+token;
  const response=await fetch("http://127.0.0.1:8180/api"+route,{method,headers,body:JSON.stringify(body)});
  const data=await response.text();
  assert.equal(response.status,expected,route+" returned HTTP "+response.status);
  return data ? JSON.parse(data) : null;
}
const counts=await request("/demo/ready");
assert.deepEqual({...counts,notifications:0},{users:182,responders:30,trusted_contacts:350,favorite_places:300,
  incident_reports:500,alerts:125,report_evidence:80,responder_documents:15,notifications:0});
assert.ok(counts.notifications>=1000);
console.log("Population and evidence counts passed");
const [student,contact,neighbor,police,admin,otherAdmin]=await Promise.all([1,2,3,151,181,182].map(async id=>
  (await request("/demo/login/"+id,null,{})).token));
await request("/admin/stats",student,undefined,"GET",403);
await request("/admin/stats",otherAdmin);
assert.equal((await request("/user/verification",student)).identityVerified,true);
assert.equal((await request("/user/verification",contact)).status,"PENDING");
assert.equal((await request("/user/verification",neighbor)).status,"DECLINED");
await request("/responder/pending-alerts",police);
const pending=await request("/admin/responder-applications",admin);
assert.equal(pending.length,15);
const officer=pending.find(p=>p.email==="person4@example.test");
assert.ok(officer.documentVersion);
const check=await request("/admin/responder-applications/"+officer.application.userId+"/check?version="+officer.documentVersion,admin,{});
console.log("Synthetic document fields",check);
await request("/admin/responder-applications/"+officer.application.userId,admin,{
  decision:"APPROVED",documentVersion:officer.documentVersion,detailsConfirmed:true,
  reviewedName:officer.fullName},"PUT");
const approved=await request("/demo/login/4",null,{});
await request("/responder/profile",approved.token);
console.log("Role separation and responder approval passed");
const area=await request("/safety/area-activity?latitudeCell=2375&longitudeCell=9039",student);
assert.deepEqual([2373,2374,2375,2376].map(lat=>area.cells.find(c=>c.latitudeCell===lat&&c.longitudeCell===9039)?.level),
  ["UNKNOWN","GREEN","YELLOW","RED"]);
const times=[];
for(const mode of ["walking","cycling","driving"]) {
  const route=await request("/map/route",student,{origin:{latitude:23.755,longitude:90.395},
    destination:{latitude:23.763,longitude:90.399},mode});
  times.push(route.seconds);
}
assert.ok(times[0]>times[1]&&times[1]>times[2]);
console.log("Area scores and mode changes passed");
const {reports}=await request("/report/user-reports",student);
let evidence;
for(const {reportId} of reports) {
  const {report}=await request("/report/details?reportId="+reportId,student);
  if(report.evidence?.length) { evidence=report.evidence[0]; break; }
}
assert.ok(evidence);
const access=await request("/media/access",student,{reference:evidence});
assert.equal(access.contentType,"image/png");
const image=await fetch(new URL(access.path,"http://127.0.0.1:8180"));
assert.ok(image.ok && (await image.arrayBuffer()).byteLength>100);
console.log("Report details and protected evidence passed");
const location={latitude:23.755,longitude:90.395,observedAt:new Date().toISOString(),accuracyMeters:8};
const body={requestId:randomUUID(),location};
const before=await request("/notifications/count",contact);
const initialNearby=await request("/notifications/count",neighbor);
const {alertId}=await request("/sos/manual",student,body,"POST",201);
assert.ok(alertId);
assert.equal((await request("/sos/manual",student,body,"POST",201)).alertId,alertId);
await request("/responder/accept-alert",neighbor,{alertId},"PUT",403);
await wait(5200);
assert.ok((await request("/notifications/count",contact)).unreadCount>before.unreadCount);
const notice=await request("/notifications/count",neighbor);
assert.ok(notice.nearby.length>initialNearby.nearby.length);
assert.ok(notice.nearby.every(n=>!n.userId&&!n.alertId&&!n.name));
await request("/responder/accept-alert",police,{alertId},"PUT");
await request("/responder/alerts/"+alertId+"/emergency-profile",police);
for(const status of ["EN_ROUTE","ARRIVED","RESOLVED"]) await request("/responder/update-status",police,{alertId,status},"PUT");
const finished=(await request("/sos/alerts",student)).alerts.find(a=>a.id===alertId);
assert.equal(finished.status,"FINISHED");
const login=async id=>(await request("/demo/login/"+id,null,{})).token;
const teamOwner=await login(24);
const currentTeam=async ()=>(await request("/sos/alerts",teamOwner)).alerts;
const teamId=(await currentTeam()).find(a=>a.status==="ACTIVE").id;
for(const [id,expected] of [[171,"ACTIVE"],[164,"FINISHED"]]) {
  await request("/responder/update-status",await login(id),{alertId:teamId,status:"RESOLVED"},"PUT");
  assert.equal((await currentTeam()).find(a=>a.id===teamId).status,expected);
}
console.log("Single and multiple responder status checks passed");
console.log("SOS retry, contact, nearby privacy, acceptance, profile and resolution passed");

const solo=(await request("/demo/login/6",null,{})).token;
await request("/simulation/auto/true",solo,undefined,"PUT");
try {
  const automatic=await request("/sos/manual",solo,{requestId:randomUUID(),location:{
    latitude:23.755,longitude:90.395,observedAt:new Date().toISOString(),accuracyMeters:8
  }},"POST",201);
  let resolved=false;
  for(let i=0;i<18;i++) {
    await wait(4000);
    const {alerts}=await request("/sos/alerts",solo);
    if(alerts.some(a=>(a.id??a.alertId)===automatic.alertId&&a.status==="FINISHED")) {
      resolved=true;
      break;
    }
  }
  assert.ok(resolved,"Expected automatic acceptance through resolution");
  console.log("Automated response passed");
} finally {
  await request("/simulation/auto/false",solo,undefined,"PUT");
}
