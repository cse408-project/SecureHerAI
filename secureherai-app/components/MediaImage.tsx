import { View } from "../display/Primitives";
import { useEffect, useState } from "react";
import { Image, type ImageProps, type ImageURISource } from "react-native";
import { resolveMedia } from "../services/media";

export default function MediaImage({ source, style, ...props }: ImageProps) {
  const reference = source && typeof source === "object" && !Array.isArray(source) ? (source as ImageURISource).uri : undefined;
  const [resolved, setResolved] = useState<{ reference: string; url: string }>();
  const url = resolved && resolved.reference === reference ? resolved.url : undefined;
  useEffect(() => {
    let active = true;
    if (reference?.startsWith("/api/media/")) {
      void resolveMedia(reference).then((href) => { if (active) setResolved({ reference, url: href }); }).catch(() => {});
    }
    return () => { active = false; };
  }, [reference]);
  if (reference?.startsWith("/api/media/") && !url) return <View style={style as never} />;
  return <Image {...props} style={style} source={url ? { uri: url } : source} />;
}
