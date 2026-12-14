package com.secureherai.secureherai_api.service;

import org.junit.jupiter.api.Test;
import java.util.*;
import java.io.IOException;
import static org.junit.jupiter.api.Assertions.*;

class DistrictRefreshTest {
    @Test void protectsAgainstPartialIndexes() throws Exception {
        String one = "<loc>https://www.thedailystar.net/sitemaps/2026/sitemap-2026-1.xml</loc>";
        String three = one.replace("-1.xml","-3.xml");
        assertEquals(1,DistrictRefresh.pages(one+one+"</sitemapindex>",2026).size());
        assertThrows(IOException.class,()->DistrictRefresh.pages(one+three+"</sitemapindex>",2026));
        assertThrows(IOException.class,()->DistrictRefresh.pages(one,2026));
        assertFalse(DistrictRefresh.sufficient(Map.of("Dhaka",89,"Khulna",4),100));
        assertTrue(DistrictRefresh.sufficient(Map.of("Dhaka",90),100));
    }
    @Test void countsOneDistrictPerArticle() throws Exception {
        var counts = new HashMap<String,Integer>();
        var names = List.of("Chattogram","Dhaka","Cox's Bazar");
        var seen = new HashSet<String>();
        var index = new StringBuilder("<urlset>");
        for (String slug : List.of("chittagong-100000","chattogram-100000","dhaka-chittagong-100001",
                "coxs-bazar-100002","dhakas-100003","unmatched-100004","dhakas-100005"))
            index.append("<loc>https://www.thedailystar.net/news/crime-justice/news/").append(slug).append("</loc>");
        index.append("</urlset>");
        for(int i=0;i<2;i++) DistrictRefresh.count(index.toString(),names,seen,counts);
        assertEquals(Map.of("Dhaka",1,"Chattogram",1,"Cox's Bazar",1),counts);
        assertThrows(IOException.class,()->DistrictRefresh.count("<urlset>",names,seen,counts));
    }
}
