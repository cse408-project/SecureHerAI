package com.secureherai.secureherai_api.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.regex.Pattern;

@Service
@Slf4j
@RequiredArgsConstructor
public class DistrictRefresh {
    private static final ZoneId DHAKA = ZoneId.of("Asia/Dhaka");
    private static final String HOST = "https://www.thedailystar.net";
    private static final Pattern ARTICLE = Pattern.compile(
            "<loc>https://www[.]thedailystar[.]net/news/(?:bangladesh/)?crime-justice/news/([a-z0-9-]+)-([0-9]{6,10})</loc>");
    private final JdbcTemplate db;
    private final TransactionTemplate transaction;

    @Scheduled(initialDelayString="${app.history.delay:PT10M}", fixedDelayString="PT24H")
    public void runMonthlyIfDue() {
        Thread.startVirtualThread(this::refresh);
    }

    void refresh() {
        var month = YearMonth.now(DHAKA);
        try {
            var done = db.queryForList("""
                select period from district_refresh where refreshed_at>=?
                or period::int < ? and extract(year from refreshed_at at time zone 'Asia/Dhaka') > period::int
                """,String.class,month.atDay(1).atStartOfDay(DHAKA).toOffsetDateTime(),month.getYear());
            String index = null;
            for (int year=2025; year<=month.getYear(); year++) {
                String period = String.valueOf(year);
                if (done.contains(period)) continue;
                if (index == null) index = fetch("/sitemap.xml");
                var paths = pages(index, year);
                if (paths.isEmpty()) continue;
                Map<String,Integer> counts = new HashMap<>();
                Set<String> seen = new HashSet<>();
                var names = new ClassPathResource("historical/names.txt").getContentAsString(StandardCharsets.UTF_8).lines().toList();
                for (String path : paths) count(fetch(path), names, seen, counts);
                int previous = db.queryForObject("select coalesce(sum(source_count),0) from district_archive where period=?",
                        Integer.class,period);
                if (!sufficient(counts, previous)) {
                    log.warn("Holding district history for {}. Coverage is incomplete.", year);
                    continue;
                }
                transaction.executeWithoutResult(status -> save(period, counts));
            }
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            log.warn("District history refresh failed. Retrying tomorrow.", e);
        }
    }

    static List<String> pages(String index, int year) throws IOException {
        if (!index.stripTrailing().endsWith("</sitemapindex>")) throw new IOException("Incomplete sitemap");
        var paths = Pattern.compile("<loc>https://www[.]thedailystar[.]net(/sitemaps/"+year+
                "/sitemap-"+year+"-[0-9]+[.]xml)</loc>").matcher(index).results()
                .map(m -> m.group(1)).distinct().toList();
        if (paths.size()>20) throw new IOException("Unexpected number of pages");
        for (int n=1; n<=paths.size(); n++)
            if (!paths.contains("/sitemaps/"+year+"/sitemap-"+year+"-"+n+".xml"))
                throw new IOException("Missing sitemap page");
        return paths;
    }

    static boolean sufficient(Map<String,Integer> counts, int previous) {
        long total = counts.values().stream().filter(n -> n >= 5).mapToLong(Integer::longValue).sum();
        return total > 0 && total * 10 >= previous * 9L;
    }

    static void count(String xml, List<String> names, Set<String> seen, Map<String,Integer> counts) throws IOException {
        if (!xml.stripTrailing().endsWith("</urlset>")) throw new IOException("Incomplete article index");
        var match = ARTICLE.matcher(xml);
        while (match.find()) {
            String slug = "-" + match.group(1).replace("chittagong","chattogram").replace("barisal","barishal")
                    .replace("comilla","cumilla").replace("jessore","jashore").replace("bogra","bogura")
                    .replace("netrakona","netrokona").replace("maulvibazar","moulvibazar")
                    .replace("jhalokati","jhalakathi").replace("cox-bazar","coxs-bazar") + "-";
            if (!seen.add(match.group(2)) || !seen.add(slug)) continue;
            String district = null;
            for (var name : names) {
                String key = name.toLowerCase(Locale.ROOT).replace("'","").replace(" ","-");
                if (!slug.contains("-"+key+"-") && !slug.contains("-"+key+"s-")) continue;
                if (district != null) { district=null; break; }
                district = name;
            }
            if (district != null) counts.merge(district,1,Integer::sum);
        }
    }

    private void save(String year, Map<String,Integer> counts) {
        var districts = counts.keySet().stream().filter(name -> counts.get(name)>=5).sorted().toList();
        db.batchUpdate("""
            insert into district_archive(id,district,period,source_count,records,state,reviewed_at)
            values(gen_random_uuid(),?,?,?,?,'PUBLISHED',now())
            on conflict(district,period) do update set records=excluded.records, source_count=excluded.source_count,
                reviewed_at=now(),revision=district_archive.revision+1,state='PUBLISHED'
            where district_archive.reviewed_by is null and district_archive.state in ('PUBLISHED','WITHDRAWN')
            """,districts,64,(ps,name) -> {
                ps.setString(1,name); ps.setString(2,year);
                ps.setInt(3,counts.get(name)); ps.setInt(4,counts.get(name));
            });
        db.update("update district_archive set state='WITHDRAWN',revision=revision+1 where period=? and reviewed_by is null and state='PUBLISHED' and reviewed_at<now()",year);
        db.update("insert into district_refresh(period) values(?) on conflict(period) do update set refreshed_at=now()",year);
    }

    private static String fetch(String path) throws IOException, InterruptedException {
        var request = HttpRequest.newBuilder(URI.create(HOST+path)).timeout(Duration.ofSeconds(45)).build();
        var response = HttpClient.newHttpClient().send(request,HttpResponse.BodyHandlers.ofString());
        if (response.statusCode()!=200) throw new IOException("Index HTTP "+response.statusCode());
        return response.body();
    }
}
