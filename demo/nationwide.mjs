import fs from "node:fs";
import assert from "node:assert/strict";
const anchors = JSON.parse(fs.readFileSync(new URL("./anchors.json",import.meta.url)));
const shapes = JSON.parse(fs.readFileSync(new URL("../secureherai-app/assets/districts.json",import.meta.url)));

function ringContains(ring, x, y) {
  let hit = false;
  let [a,b] = ring.at(-1);
  for(const [c,d] of ring) {
    if ((b>y)!==(d>y) && x<(a-c)*(y-d)/(b-d)+c) hit=!hit;
    a=c; b=d;
  }
  return hit;
}
function inside(district,x,y) {
  return shapes[district].some(([outer,...holes])=>ringContains(outer,x,y)&&!holes.some(r=>ringContains(r,x,y)));
}

// Broad area examples from the sources in README. No reported victim locations.
const dhaka = [
  ["Mirpur",90.368,23.807],["Uttara",90.400,23.873],["Dhanmondi",90.375,23.746],
  ["Mohammadpur",90.358,23.764],["Gulshan",90.416,23.793],["Badda",90.427,23.781],
  ["Bashundhara",90.433,23.815],["Farmgate",90.389,23.757],["Shahbagh",90.400,23.739],
  ["Motijheel",90.419,23.732],["Old Dhaka",90.408,23.711],["Jatrabari",90.436,23.711],
];
const reported = [dhaka[0],dhaka[1],dhaka[3],dhaka[7],dhaka[9],dhaka[11]];
export function nationalSeed(seed=408) {
  // Seeded PRNG keeps a presentation reproducible across resets.
  let state=seed>>>0;
  const random=()=> (state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296;
  const choose=list=>list[Math.floor(random()*list.length)];
  const people=[], incidents=[];
  let i=182,n=0;
  for (const district of ["Dhaka",...Object.keys(anchors).filter(name=>name!=="Dhaka")]) {
    const capital=district==="Dhaka";
    const {records,places}=anchors[district];
    const hubs=capital?dhaka:places;
    const base=capital?1:i+1;
    function point(hub,spread) {
      const [area,x,y]=hub;
      for(let t=0;t<100;t++) {
        const angle=random()*2*Math.PI, distance=Math.sqrt(random())*spread;
        const lon=Number((x+distance*Math.cos(angle)).toFixed(6));
        const lat=Number((y+distance*Math.sin(angle)).toFixed(6));
        if (Math.floor(lon*100)===9039 && Math.floor(lat*100)>=2373 && Math.floor(lat*100)<=2376) continue;
        if(inside(district,lon,lat)) return {district,area,lat,lon};
      }
      throw Error("Could not sample "+area+" in "+district);
    }
    if(!capital) {
      for(let k=0;k<12;k++) {
        const role=k<10?"USER":"RESPONDER";
        const kind=k===10?"POLICE":choose(["MEDICAL","MEDICAL","FIRE","OTHER"]);
        people.push({i:++i,role,kind,base,...point(k<5||k>=10?hubs[0]:choose(hubs),0.003)});
      }
    }
    // Coverage floor in every district. Absence from the archive isn't evidence of safety.
    const count=capital?180:20+records;
    for(let k=0;k<count;k++) {
      const key=++n;
      const scenario=key<=18;
      const cluster=!capital && k < Math.min(12,4+Math.floor(records/4));
      let location;
      if(scenario) {
        const offset=key===1?0:key<=4?1:key<=9?2:3;
        location={district,area:offset<2?"Shahbagh":"Farmgate",
          lat:+(23.732+offset*0.01+random()*0.005).toFixed(6),lon:+(90.392+random()*0.005).toFixed(6)};
      } else if(cluster) {
        const [,x,y]=hubs[0];
        for(let attempt=0;attempt<200;attempt++) {
          const candidate=point(hubs[0],0.0025);
          if (Math.floor(x*100)===Math.floor(candidate.lon*100) && Math.floor(y*100)===Math.floor(candidate.lat*100)) {
            location=candidate;
            break;
          }
        }
        assert.ok(location,"No suitable cluster in "+district);
      } else {
        const hub=capital ? choose(random()<0.44?reported:hubs) : random()<0.36?hubs[0]:choose(hubs);
        location=point(hub,random()<0.63?0.003:0.009);
      }
      assert.ok(inside(district,location.lon,location.lat));
      const age=scenario?(key===1?1:key<=4?60:2):
        cluster ? (records ? 1 : 49)+Math.floor(random()*10) : Math.floor(random()**1.6*135);
      incidents.push({...location,n:key,author:base+k%(capital?150:10),
        minutes:age*1440+key+1,category:1+Math.floor(random()*6),base,ordinal:k,cluster});
    }
  }
  assert.equal(new Set(incidents.map(r=>r.district)).size,64);
  assert.equal(new Set(incidents.map(r=>[r.lat,r.lon].join())).size,incidents.length);
  return {people,incidents};
}
