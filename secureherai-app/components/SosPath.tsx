import { useEffect, useMemo, useState } from "react";
import { Text, View } from "../display/Primitives";
import api from "../services/api";
import { Action, styles } from "./SafetyUI";
import SafetyMap from "./SafetyMap";
import { pin, type Coordinate } from "./SafetyMap.types";

type Point = {latitude:number; longitude:number; lastUpdate?:string};

export default function SosPath({id, active}: {id:string; active:boolean}) {
  const [open,setOpen] = useState(false);
  const [points,setPoints] = useState<Point[]>();
  const [error,setError] = useState(false);
  useEffect(() => {
    if (!open) return;
    let mounted = true;
    async function load() {
      try {
        const path = await api.request<Point[]>("/sos/alerts/"+id+"/location/path");
        if (mounted) { setPoints(path); setError(false); }
      } catch { if (mounted) { setPoints(undefined); setError(true); } }
    }
    void load();
    const timer = active ? setInterval(load, 30000) : undefined;
    return () => { mounted=false; clearInterval(timer); };
  }, [open,id,active]);
  const coords = useMemo(() => points?.map(p => [p.longitude,p.latitude] as Coordinate) ?? [],[points]);
  const last = points?.at(-1)?.lastUpdate;
  return <View style={{gap:8}}>
    <Action title={open ? "Hide SOS path" : "View SOS path"} icon="timeline" onPress={() => { setPoints(undefined); setError(false); setOpen(!open); }} />
    {open && (coords.length ? <>
      <View style={{height:300, borderRadius:10, overflow:"hidden"}}>
        <SafetyMap center={coords[coords.length-1]} points={{type:"FeatureCollection",features:coords.map((c,i) =>
        pin(c,i === coords.length-1 ? "destination" : i === 0 ? "origin" : "current"))}}
        route={coords.length < 2 ? undefined : {type:"FeatureCollection",features:[{type:"Feature", properties:null,
          geometry:{type:"LineString",coordinates:coords}}]}} />
      </View>
      <Text copy style={styles.body}>The line connects GPS samples and may skip turns.</Text>
      {last ? <Text copy style={styles.body}>Last update {new Date(last).toLocaleString()}</Text> : null}
    </> : <Text copy style={styles.body}>{error ? "Location is unavailable." : points ? "No location available" : "Loading..."}</Text>)}
  </View>;
}
