import com.fasterxml.jackson.databind.ObjectMapper;
import com.secureherai.secureherai_api.config.LocalEnvironment;
import org.springframework.core.env.StandardEnvironment;
import java.nio.file.*;
import com.fasterxml.jackson.databind.node.*;
import com.secureherai.secureherai_api.service.EmergencyIdentity;
import java.sql.*;
import java.util.*;

// Operator-only command. Uses the API's configured database, never a browser credential.
public class Publish {
    public static void main(String[] args) {
        try {
            var env=new StandardEnvironment();
            env.setActiveProfiles("local");
            new LocalEnvironment().postProcessEnvironment(env,null);
            String schema=env.getProperty("DB_SCHEMA","secureher");
            if(!schema.matches("[a-zA-Z_][a-zA-Z0-9_]*") || schema.equalsIgnoreCase("public"))
                throw new IllegalStateException("Expected private API schema");
            var props=new Properties();
            props.put("user",env.getRequiredProperty("SPRING_DATASOURCE_USERNAME"));
            props.put("password",env.getRequiredProperty("SPRING_DATASOURCE_PASSWORD"));
            props.put("sslmode",env.getProperty("DB_SSL_MODE","require"));
            props.put("sslrootcert",env.getProperty("DB_SSL_ROOT_CERT",""));
            props.put("connectTimeout","10");
            props.put("socketTimeout","60");
            String url=env.getRequiredProperty("SPRING_DATASOURCE_URL");
            try(var c=DriverManager.getConnection(url,props)) {
                c.setSchema(schema);
                c.setAutoCommit(false);
                if(!schema.equals(c.getSchema())) throw new IllegalStateException("Unknown schema");
                var sql = c.createStatement();
                sql.execute("select pg_advisory_xact_lock(89771213)");
                boolean publish = Arrays.equals(args, new String[]{"--publish"});
                boolean trial = Arrays.equals(args, new String[]{"--trial"});
                long admins = count(c, "users where role='ADMIN'");
                if ((publish || trial) && count(c,"users where generated") == 0) {
                    load(c, env);
                }
                long people=count(c,"users where generated");
                long reports=count(c,"incident_reports where generated");
                long alerts=count(c,"alerts where generated");
                long assignments=count(c,"alert_responders ar join alerts a on ar.alert_id=a.id where a.generated");
                long inbox=count(c,"notifications n join users u on u.id=n.user_id where u.generated");
                long images=count(c,"generated_image");
                long contacts=count(c,"trusted_contacts t join users u on t.user_id=u.id where u.generated");
                long places=count(c,"favorite_places p join users u on p.user_id=u.id where u.generated");
                System.out.printf("Generated people %d reports %d SOS %d assignments %d inbox %d images %d contacts %d places %d. Admins %d%n",
                        people,reports,alerts,assignments,inbox,images,contacts,places,admins);
                if (admins!=count(c,"users where role='ADMIN'") || count(c,"users where generated and role='ADMIN'")>0)
                    throw new IllegalStateException("Administrator mismatch");
                if ((publish||trial) && (people!=936 || reports!=2079 || alerts!=440 || inbox<5600 ||
                        contacts!=1610 || places!=1560 || assignments<300 || images!=1220))
                    throw new IllegalStateException("Incomplete dataset");
                if (trial) { c.rollback(); System.out.println("Trial rolled back"); }
                else c.commit();
            }
        } catch(Exception error) {
            System.err.println("Dataset operation failed. "+error.getClass().getSimpleName()
                    +(error instanceof SQLException e?" SQL state "+e.getSQLState():"")
                    +" at "+error.getStackTrace()[0]);
            System.exit(1);
        }
    }

    private static long count(Connection c, String query) throws SQLException {
        try(var statement=c.createStatement(); var row=statement.executeQuery("select count(*) from "+query)) {
            row.next();
            return row.getLong(1);
        }
    }

    private static void load(Connection c, StandardEnvironment env) throws Exception {
        var source = new ObjectMapper().readTree(Path.of("../demo/.runtime/verified.json").toFile());
        var identity = new EmergencyIdentity(env.getProperty("EMERGENCY_NID_KEY",""));
        if (!identity.available() || source.path("users").size()!=938) throw new IllegalStateException();
        Set<String> owners = new HashSet<>();
        Set<String> admins = new HashSet<>();
        for (var u:source.get("users")) {
            String id=u.path("id").asText();
            if (!u.path("email").asText().matches("person[0-9]+@example[.]test") || !u.path("password_hash").asText().equals("!"))
                throw new IllegalArgumentException();
            if (u.path("role").asText().equals("ADMIN")) admins.add(id);
            else owners.add(id);
        }
        if (owners.size()!=936 || admins.size()!=2) throw new IllegalArgumentException();
        Set<String> excludedImages = new HashSet<>();
        for (var row : source.get("stored_media")) {
            if (admins.contains(row.path("owner").asText())) excludedImages.add(row.get("id").asText());
        }
        var columns = new LinkedHashMap<String,String>();
        try(var st=c.createStatement();var rs=st.executeQuery("""
            select table_name,string_agg(quote_ident(column_name),',' order by ordinal_position)
            from information_schema.columns where table_schema=current_schema() and is_identity='NO' and is_generated='NEVER'
            group by table_name
            """)) {
            while(rs.next()) columns.put(rs.getString(1),rs.getString(2));
        }
        for (String table:List.of("users","settings","responders","responder_applications","favorite_places",
                "emergency_profile","identity_review","trusted_contacts","nearby_preferences","nearby_presence",
                "alerts","alert_responders","alert_location","nearby_broadcast","nearby_notice","incident_reports",
                "report_claims","stored_media","generated_image","report_evidence","responder_documents","notifications")) {
            ArrayNode records=(ArrayNode)source.get(table);
            var rows=records.elements();
            while (rows.hasNext()) {
                var row=(ObjectNode)rows.next();
                if (excludedImages.contains(row.path("media_id").asText())) { rows.remove(); continue; }
                String owner=row.path(table.equals("users")?"id":table.equals("stored_media")?"owner":"user_id").asText();
                if (admins.contains(owner)) { rows.remove(); continue; }
                if (!owner.isEmpty() && !owners.contains(owner)) throw new IllegalArgumentException();
                if (row.has("reviewed_by")) row.putNull("reviewed_by");
                switch(table) {
                    case "users" -> {
                        row.put("generated",true).put("is_account_non_locked",false);
                        row.putNull("last_location_update");
                    }
                    case "responders" -> row.put("is_active",false);
                    case "notifications" -> row.put("title","Generated · "+row.get("title").asText());
                    case "stored_media" -> row.put("storage_backend","seed");
                    case "alerts" -> row.put("address","Generated · "+row.get("address").asText());
                    case "identity_review","emergency_profile" -> {
                        boolean profile=table.equals("emergency_profile");
                        String field=profile?"nid_ciphertext":"photo";
                        if (row.hasNonNull(field)) {
                            UUID key=UUID.fromString(row.get(profile?"user_id":"version").asText());
                            row.put(field,"\\x"+HexFormat.of().formatHex(identity.seal(key,row.get(field).asText())));
                        }
                    }
                }
            }
            String fields=Objects.requireNonNull(columns.get(table));
            System.out.println("Importing "+table+" ("+records.size()+")");
            try(var insert=c.prepareStatement("insert into "+table+" ("+fields+") select "+fields+
                    " from jsonb_populate_recordset(null::"+table+", ?::jsonb)")) {
                insert.setString(1,records.toString());
                if (insert.executeUpdate()!=records.size()) throw new IllegalStateException();
            }
        }
        c.createStatement().executeUpdate("""
            insert into notifications(user_id, priority, created_at, sent_at, channel, status, type, title, message, alert_id)
            select distinct receiver.id, 1, a.triggered_at, a.triggered_at, 'IN_APP', 'SENT', 'EMERGENCY_TRUSTED_CONTACT',
                   'Generated · Trusted contact SOS', 'A generated contact sent an SOS.', a.id
            from alerts a join trusted_contacts t on t.user_id = a.user_id
            join users receiver on receiver.email=t.email and receiver.generated
            where a.generated and a.status in ('WAITING','ACTIVE')
            """);
        // Existing cases already have their recipients. Never re-dispatch the historical batch on import.
        c.createStatement().executeUpdate("""
            insert into nearby_broadcast(alert_id,user_id)
            select id,user_id from alerts where generated and status in ('ACTIVE','WAITING') on conflict do nothing
            """);
    }
}
