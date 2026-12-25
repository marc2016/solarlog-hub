/** Aerial images of a German state, published as open data by its surveying office. */
export interface Imagery {
  /** WMS address. */
  url: string;
  layer: string;
  /** Demanded by the licence; shown on the map. */
  attribution: string;
}

const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noreferrer">${text}</a>`;
const BY = link("https://www.govdata.de/dl-de/by-2-0", "dl-de/by-2-0");
const ZERO = link("https://www.govdata.de/dl-de/zero-2-0", "dl-de/zero-2-0");
const CC_BY = link("https://creativecommons.org/licenses/by/4.0/deed.de", "CC BY 4.0");

const BRANDENBURG_BERLIN: Imagery = {
  url: "https://isk.geobasis-bb.de/mapproxy/dop20c/service/wms",
  layer: "bebb_dop20c",
  attribution: `© GeoBasis-DE/LGB, Geoportal Berlin, ${BY}`,
};

/**
 * By ISO 3166-2 code. Bremen is missing because no service with a free licence is known,
 * Schleswig-Holstein because the layer of its service (CC BY 4.0) is not confirmed.
 */
const IMAGERY: Record<string, Imagery> = {
  "DE-BW": {
    url: "https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C",
    layer: "IMAGES_DOP_20_RGB",
    attribution: `© LGL-BW, ${BY}`,
  },
  "DE-BY": {
    url: "https://geoservices.bayern.de/od/wms/dop/v1/dop20",
    layer: "by_dop20c",
    attribution: `© Bayerische Vermessungsverwaltung, ${CC_BY}`,
  },
  "DE-BE": BRANDENBURG_BERLIN,
  "DE-BB": BRANDENBURG_BERLIN,
  "DE-HH": {
    url: "https://geodienste.hamburg.de/wms_dop_zeitreihe_unbelaubt",
    layer: "dop_zeitreihe_unbelaubt",
    attribution: `© Freie und Hansestadt Hamburg, LGV, ${BY}`,
  },
  "DE-HE": {
    url: "https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows",
    layer: "he_dop20_rgb",
    attribution: `© Hessische Verwaltung für Bodenmanagement und Geoinformation, ${ZERO}`,
  },
  "DE-MV": {
    url: "https://www.geodaten-mv.de/dienste/adv_dop",
    layer: "mv_dop",
    attribution: `© GeoBasis-DE/MV, ${CC_BY}`,
  },
  "DE-NI": {
    url: "https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms",
    layer: "ni_dop20",
    attribution: `© GeoBasis-DE/LGLN, ${CC_BY}`,
  },
  "DE-NW": {
    url: "https://www.wms.nrw.de/geobasis/wms_nw_dop",
    layer: "nw_dop_rgb",
    attribution: `Geobasis NRW, ${ZERO}`,
  },
  "DE-RP": {
    url: "https://geo4.service24.rlp.de/wms/rp_dop20.fcgi",
    layer: "rp_dop20",
    attribution: `© GeoBasis-DE/LVermGeoRP, ${BY}`,
  },
  "DE-SL": {
    url: "https://geoportal.saarland.de/freewms/truedop",
    layer: "sl_dop20_rgb",
    attribution: `© GeoBasis DE/LVGL-SL, ${BY}`,
  },
  "DE-SN": {
    url: "https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest",
    layer: "sn_dop_020",
    attribution: `© GeoSN, ${BY}`,
  },
  "DE-ST": {
    url: "https://www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_DOP_WMS_OpenData/guest",
    layer: "lsa_lvermgeo_dop20_2",
    attribution: `© GeoBasis-DE/LVermGeo LSA, ${BY}`,
  },
  "DE-TH": {
    url: "https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP",
    layer: "th_dop",
    attribution: `© GDI-Th, ${BY}`,
  },
};

export const imageryOf = (region: string | null): Imagery | null => IMAGERY[region ?? ""] ?? null;
