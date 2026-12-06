// One item per child sitemap, so "Fetch child sitemaps" downloads each of them.
return $input.first().json.childSitemaps.map(url => ({ json: { url } }));
