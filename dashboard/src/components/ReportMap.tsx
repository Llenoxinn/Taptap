import { useEffect, useRef } from "react";
import { GeoJSONSource, Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { PRIORITY_COLOR, PRIORITY_LABEL } from "../queueLogic.ts";
import { Priority, ReportRow } from "../types.ts";

interface ReportMapProps {
  reports: ReportRow[];
  selectedId: string | null;
  onSelect: (msgId: string) => void;
}

function createPinElement(priority: Priority, selected: boolean, label: string): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = `map-pin ${selected ? "map-pin-selected" : ""}`;
  el.title = label;
  const color = PRIORITY_COLOR[priority];
  const shape =
    priority === 0
      ? `<circle cx="11" cy="11" r="8" fill="${color}" stroke="#0E1116" stroke-width="2" />`
      : priority === 1
        ? `<polygon points="11,2 20,19 2,19" fill="${color}" stroke="#0E1116" stroke-width="2" />`
        : `<rect x="3" y="3" width="16" height="16" fill="${color}" stroke="#0E1116" stroke-width="2" />`;
  el.innerHTML = `<svg width="22" height="22" viewBox="0 0 22 22">${shape}</svg>`;
  return el;
}

export function ReportMap({ reports, selectedId, onSelect }: ReportMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let map: MapLibreMap | null = null;
    try {
      map = new MapLibreMap({
        container: el,
        style: {
          version: 8,
          sources: {
            osm: {
              type: "raster",
              tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
              tileSize: 256,
              attribution: "© OpenStreetMap contributors",
            },
          },
          layers: [{ id: "osm-tiles", type: "raster", source: "osm" }],
        },
        center: [123.8854, 10.3157], // Cebu default
        zoom: 11,
      });

      map.on("load", () => {
        if (!map) return;
        map.addSource("report-clusters", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
          cluster: true,
          clusterMaxZoom: 12,
          clusterRadius: 45,
        });
        map.addLayer({
          id: "clusters",
          type: "circle",
          source: "report-clusters",
          filter: ["has", "point_count"],
          paint: {
            "circle-color": "#E8D44D",
            "circle-radius": 18,
            "circle-stroke-width": 2,
            "circle-stroke-color": "#0E1116",
          },
        });
      });

      mapRef.current = map;
    } catch {
      mapRef.current = null;
    }

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const located = reports.filter((r) => r.lat !== null && r.lon !== null);
    const source = map.getSource("report-clusters") as GeoJSONSource | undefined;
    if (source) {
      source.setData({
        type: "FeatureCollection",
        features: located.map((r) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [r.lon!, r.lat!] },
          properties: { msg_id: r.msg_id, priority: r.priority },
        })),
      });
    }

    for (const r of located) {
      const pin = createPinElement(
        r.priority,
        r.msg_id === selectedId,
        `${PRIORITY_LABEL[r.priority]} · ${r.people} people`,
      );
      pin.onclick = () => onSelect(r.msg_id);
      const marker = new Marker({ element: pin })
        .setLngLat([r.lon!, r.lat!])
        .addTo(map);
      markersRef.current.push(marker);
    }

    const sel = located.find((r) => r.msg_id === selectedId);
    if (sel) {
      map.easeTo({ center: [sel.lon!, sel.lat!], duration: 300 });
    }
  }, [reports, selectedId, onSelect]);

  return (
    <div className="map-pane" data-testid="report-map">
      <div ref={containerRef} className="map-canvas" />
      <div className="map-legend">
        <span><i className="leg-dot leg-crit" /> Critical</span>
        <span><i className="leg-tri leg-urg" /> Urgent</span>
        <span><i className="leg-sq leg-info" /> Info</span>
      </div>
    </div>
  );
}
