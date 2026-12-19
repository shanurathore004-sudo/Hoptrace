// Known tracking / ad-tech domains. Matched by domain suffix.
// category: MMP (attribution), Tracker (affiliate platform), Network, Shortener, Ads, Store
const KNOWN = {
  // Mobile measurement partners
  'appsflyer.com': ['AppsFlyer', 'MMP'],
  'onelink.me': ['AppsFlyer OneLink', 'MMP'],
  'adjust.com': ['Adjust', 'MMP'],
  'adjust.io': ['Adjust', 'MMP'],
  'adj.st': ['Adjust', 'MMP'],
  'go.link': ['Adjust', 'MMP'],
  'app.link': ['Branch', 'MMP'],
  'branch.io': ['Branch', 'MMP'],
  'bnc.lt': ['Branch', 'MMP'],
  'kochava.com': ['Kochava', 'MMP'],
  'singular.net': ['Singular', 'MMP'],
  'sng.link': ['Singular', 'MMP'],
  'appmetrica.yandex.com': ['AppMetrica', 'MMP'],
  'tenjin.io': ['Tenjin', 'MMP'],
  'airbridge.io': ['Airbridge', 'MMP'],
  'abr.ge': ['Airbridge', 'MMP'],
  // Affiliate tracking platforms
  'go2cloud.org': ['TUNE / HasOffers', 'Tracker'],
  'hasoffers.com': ['TUNE / HasOffers', 'Tracker'],
  'tlnk.io': ['TUNE', 'Tracker'],
  'go2affise.com': ['Affise', 'Tracker'],
  'affise.com': ['Affise', 'Tracker'],
  'everflow.io': ['Everflow', 'Tracker'],
  'eflow.team': ['Everflow', 'Tracker'],
  'trackier.com': ['Trackier', 'Tracker'],
  'gotrackier.com': ['Trackier', 'Tracker'],
  'offer18.com': ['Offer18', 'Tracker'],
  'voluum.com': ['Voluum', 'Tracker'],
  'bemob.com': ['BeMob', 'Tracker'],
  'redtrack.io': ['RedTrack', 'Tracker'],
  'binom.org': ['Binom', 'Tracker'],
  'scaleo.io': ['Scaleo', 'Tracker'],
  'cake.com': ['CAKE', 'Tracker'],
  'impact.com': ['impact.com', 'Tracker'],
  'sjv.io': ['impact.com', 'Tracker'],
  'pxf.io': ['impact.com', 'Tracker'],
  'prf.hn': ['Partnerize', 'Tracker'],
  // Affiliate networks
  'sapp.digital': ['Sapphyre', 'Network'],
  'anrdoezrs.net': ['CJ Affiliate', 'Network'],
  'dpbolvw.net': ['CJ Affiliate', 'Network'],
  'jdoqocy.com': ['CJ Affiliate', 'Network'],
  'kqzyfj.com': ['CJ Affiliate', 'Network'],
  'tkqlhce.com': ['CJ Affiliate', 'Network'],
  'linksynergy.com': ['Rakuten Advertising', 'Network'],
  'awin1.com': ['Awin', 'Network'],
  'shareasale.com': ['ShareASale', 'Network'],
  'clickbank.net': ['ClickBank', 'Network'],
  'admitad.com': ['Admitad', 'Network'],
  'ad.admitad.com': ['Admitad', 'Network'],
  // Ad platforms
  'doubleclick.net': ['Google Ads (DoubleClick)', 'Ads'],
  'googleadservices.com': ['Google Ads', 'Ads'],
  'app-measurement.com': ['Firebase', 'Ads'],
  'facebook.com': ['Meta', 'Ads'],
  'fb.me': ['Meta', 'Ads'],
  'unityads.unity3d.com': ['Unity Ads', 'Ads'],
  'applovin.com': ['AppLovin', 'Ads'],
  'ironsrc.mobi': ['ironSource', 'Ads'],
  'tiktok.com': ['TikTok', 'Ads'],
  // Shorteners
  'bit.ly': ['Bitly', 'Shortener'],
  'tinyurl.com': ['TinyURL', 'Shortener'],
  't.co': ['X / Twitter', 'Shortener'],
  'goo.gl': ['Google', 'Shortener'],
  'rebrand.ly': ['Rebrandly', 'Shortener'],
  'amzn.to': ['Amazon', 'Shortener'],
  'is.gd': ['is.gd', 'Shortener'],
  // Stores
  'play.google.com': ['Google Play', 'Store'],
  'apps.apple.com': ['App Store', 'Store'],
  'itunes.apple.com': ['App Store', 'Store'],
};

// Brand website used to fetch a logo when the tracking domain differs from the company's site.
const LOGO_DOMAIN = {
  'AppsFlyer': 'appsflyer.com', 'AppsFlyer OneLink': 'appsflyer.com', 'Adjust': 'adjust.com', 'Branch': 'branch.io',
  'Kochava': 'kochava.com', 'Singular': 'singular.net', 'AppMetrica': 'appmetrica.yandex.com', 'Tenjin': 'tenjin.com',
  'Airbridge': 'airbridge.io', 'TUNE / HasOffers': 'tune.com', 'TUNE': 'tune.com', 'Affise': 'affise.com',
  'Everflow': 'everflow.io', 'Trackier': 'trackier.com', 'Offer18': 'offer18.com', 'Voluum': 'voluum.com',
  'impact.com': 'impact.com', 'Partnerize': 'partnerize.com', 'CJ Affiliate': 'cj.com',
  'Rakuten Advertising': 'rakutenadvertising.com', 'Awin': 'awin.com', 'Google Ads (DoubleClick)': 'ads.google.com',
  'Google Ads': 'ads.google.com', 'Meta': 'meta.com', 'Bitly': 'bitly.com', 'X / Twitter': 'x.com',
  'Amazon': 'amazon.com', 'Google Play': 'play.google.com', 'App Store': 'apps.apple.com',
};

export function identifyNetwork(host) {
  if (!host) return null;
  const h = host.toLowerCase().replace(/^www\./, '');
  const parts = h.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const suffix = parts.slice(i).join('.');
    if (KNOWN[suffix]) {
      const [name, category] = KNOWN[suffix];
      return { name, category, logo: LOGO_DOMAIN[name] || suffix };
    }
  }
  return null;
}
