// Prepare rows — exactly the columns of the competitor_ads data table, one row per brand and country.
const settings = $('Settings').first().json;
const { brands } = $input.first().json;
return brands.map(b => ({
  json: {
    run_id: settings.runId,
    period_days: settings.lookbackDays,
    brand: b.brand,
    country: b.country,
    active_ads: b.activeAds,
    new_ads: b.newAds,
    text_ads: b.textAds,
    image_ads: b.imageAds,
    video_ads: b.videoAds,
    shown_min: b.shownMin,
    // 0 = no upper bound: some of the brand's ads were shown so often that Google gives only a lower bound
    shown_max: b.openEnded ? 0 : b.shownMax,
    surfaces: b.surfaces.map(x => `${x.name}:${x.ads}`).join('|'),
  },
}));
