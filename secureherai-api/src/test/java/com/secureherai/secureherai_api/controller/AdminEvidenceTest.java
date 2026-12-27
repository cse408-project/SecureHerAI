package com.secureherai.secureherai_api.controller;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import java.sql.DriverManager;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class AdminEvidenceTest {
    @Test
    void queueGivesContextWithoutNamingAnonymousReportAuthors() throws Exception {
        try (var connection = DriverManager.getConnection("jdbc:h2:mem:adminqueue;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE")) {
            var db = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
            db.execute("create table users(id int, full_name varchar)");
            db.execute("create table alerts(id int,user_id int,incident_type varchar,triggered_at timestamp,trigger_method varchar,generated boolean,status varchar,address varchar,severity varchar)");
            db.execute("create table incident_reports(id int,user_id int,incident_type varchar,incident_time timestamp,anonymous boolean,generated boolean,status varchar,address varchar)");
            db.execute("create table sos_evidence(alert_id int,created_at timestamp)");
            db.execute("create table report_evidence(report_id int,uploaded_at timestamp)");
            db.execute("insert into users values(1, 'Sample User')");
            db.execute("insert into alerts values(2,1,'emergency',now(),'manual',true,'ACTIVE','Dhaka','HIGH')");
            db.execute("insert into incident_reports values(3,1,'theft',now(),true,true,'submitted','Other area')");
            db.execute("insert into sos_evidence values(2,now()),(2,now())");
            db.execute("insert into report_evidence values(3,timestamp '2020-01-01 12:00:00')");
            var controller = new AdminController(db, null, null);
            var rows = (List<?>) controller.evidence(0, false).getBody();
            var page = (Map<?, ?>) controller.evidence(0, true).getBody();
            assertEquals(rows, page.get("items"));
            assertEquals(false, page.get("hasMore"));
            assertEquals(2, rows.size());
            var first = (Map<?,?>) rows.get(0);
            assertEquals("Sample User", first.get("victimName"));
            assertEquals("Dhaka", first.get("address"));
            assertEquals(2L, first.get("files"));
            assertNull(((Map<?,?>) rows.get(1)).get("victimName"));
        }
    }
}
