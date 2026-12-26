/** The app's few line icons, 24-unit grid, 1.6 stroke. Drawn here so they match each other and the type. */
import Svg, { Circle, Path, Rect } from "react-native-svg";

export type IconName =
  | "mic"
  | "stop"
  | "eye"
  | "eyeOff"
  | "bookmark"
  | "bookmarkFilled"
  | "type"
  | "list"
  | "chart"
  | "gear"
  | "chevron"
  | "close"
  | "spark"
  | "offline"
  | "lock"
  | "sound"
  | "none";

export function Icon({ name, color, size = 22 }: { name: IconName; color: string; size?: number }) {
  const s = { stroke: color, strokeWidth: 1.6, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === "mic" && (
        <>
          <Rect x={9} y={3} width={6} height={11} rx={3} {...s} />
          <Path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" {...s} />
        </>
      )}
      {name === "stop" && <Rect x={7} y={7} width={10} height={10} rx={2} fill={color} />}
      {name === "eye" && (
        <>
          <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" {...s} />
          <Circle cx={12} cy={12} r={2.8} {...s} />
        </>
      )}
      {name === "eyeOff" && (
        <>
          <Path d="M4 4l16 16M9.9 6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.3M6.3 7.6A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.3-1.1" {...s} />
          <Path d="M10 10.1a2.8 2.8 0 0 0 3.9 3.9" {...s} />
        </>
      )}
      {name === "bookmark" && <Path d="M7 3.5h10v17l-5-3.6-5 3.6Z" {...s} />}
      {name === "bookmarkFilled" && <Path d="M7 3.5h10v17l-5-3.6-5 3.6Z" {...s} fill={color} />}
      {name === "type" && <Path d="M4 7V5h11v2M9.5 5v14M7.5 19h4M14 12v-1.5h7V12M17.5 10.5V19M16 19h3" {...s} />}
      {name === "list" && <Path d="M8 6.5h12M8 12h12M8 17.5h12M4 6.5h.01M4 12h.01M4 17.5h.01" {...s} strokeWidth={1.8} />}
      {name === "chart" && <Path d="M4 20V10M10 20V4M16 20v-7M21 20H3" {...s} />}
      {name === "gear" && (
        <>
          <Path d="M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9" {...s} />
          <Circle cx={15} cy={7.5} r={2} {...s} />
          <Circle cx={9} cy={16.5} r={2} {...s} />
        </>
      )}
      {name === "chevron" && <Path d="M9 5.5 15.5 12 9 18.5" {...s} />}
      {name === "close" && <Path d="M6 6l12 12M18 6 6 18" {...s} />}
      {name === "spark" && <Path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5" {...s} />}
      {name === "offline" && <Path d="M3 9.5a13 13 0 0 1 4.6-2.9M11 5.6a13 13 0 0 1 10 3.9M6.2 13a8.5 8.5 0 0 1 3.3-2M13.6 10.7a8.5 8.5 0 0 1 4.2 2.3M9.4 16.4a4 4 0 0 1 5.2 0M12 19.5h.01M4 4l16 16" {...s} />}
      {name === "lock" && (
        <>
          <Rect x={5} y={10.5} width={14} height={10} rx={2.5} {...s} />
          <Path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5M12 14.5v2" {...s} />
        </>
      )}
      {name === "sound" && <Path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5ZM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" {...s} />}
      {name === "none" && (
        <>
          <Circle cx={12} cy={12} r={8.5} {...s} />
          <Path d="M6 18 18 6" {...s} />
        </>
      )}
    </Svg>
  );
}
