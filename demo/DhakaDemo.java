import com.secureherai.secureherai_api.SecureHerAiApiApplication;
import com.secureherai.secureherai_api.controller.ResponderController;
import com.secureherai.secureherai_api.repository.UserRepository;
import com.secureherai.secureherai_api.service.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.nio.file.*;
import java.util.*;
import java.util.List;
import java.time.LocalDateTime;

// Compiled only by the standalone launcher. This class is never in the API artifact.
@RestController
public class DhakaDemo {
    private final JdbcTemplate db;
    private final JwtService tokens;
    private final UserRepository people;
    private final EmergencyIdentity identity;
    private final ResponderController responders;
    private final NotificationService inbox;
    private volatile boolean ready;
    private final Set<UUID> auto = java.util.concurrent.ConcurrentHashMap.newKeySet();
    private final Map<UUID, LocalDateTime> steps = new HashMap<>();

    public static void main(String[] args) {
        String password = Objects.requireNonNull(System.getenv("DEMO_PASSWORD"));
        if (!password.matches("[0-9a-f]{64}")) throw new IllegalStateException("Start with npm start in demo");
        System.setProperty("spring.devtools.restart.enabled","false");
        System.setProperty("spring.datasource.password",password);
        SpringApplication.run(new Class<?>[]{SecureHerAiApiApplication.class, DhakaDemo.class}, new String[]{
            "--spring.profiles.active=simulation", "--server.port=8180", "--server.address=127.0.0.1",
            "--spring.datasource.url=jdbc:postgresql://127.0.0.1:55439/secureher_demo",
            "--spring.datasource.username=demo", "--spring.datasource.hikari.maximum-pool-size=4",
            "--app.frontend.url=http://127.0.0.1:8181", "--app.storage.directory=media",
            "--app.speech.url=http://127.0.0.1:8090", "--app.maps.route-url=http://127.0.0.1:8180/api/demo",
            "--app.maps.search-url=http://127.0.0.1:8180/api/demo", "--spring.mail.host=",
            "--logging.level.org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration=ERROR", "--logging.level.root=WARN", "--spring.main.banner-mode=off"
        });
    }

    DhakaDemo(JdbcTemplate db, JwtService tokens, UserRepository people, ResponderController responders,
              NotificationService inbox, EmergencyIdentity identity) {
        this.identity=identity;
        this.db=db;
        this.tokens=tokens;
        this.people=people;
        this.responders=responders;
        this.inbox=inbox;
    }

    @Bean @Order(1)
    SecurityFilterChain trainingOnly(HttpSecurity http, UrlBasedCorsConfigurationSource cors) throws Exception {
        return http.securityMatcher("/api/demo/**").cors(c->c.configurationSource(cors))
            .csrf(c->c.disable()).authorizeHttpRequests(a->a.anyRequest().permitAll()).build();
    }

    @Bean
    ApplicationRunner seed(TransactionTemplate transaction, AreaActivityService areas) {
        return args -> {
            transaction.executeWithoutResult(status -> {
                db.execute((org.springframework.jdbc.core.ConnectionCallback<Void>) c -> {
                    if (!"secureher_demo".equals(c.getCatalog()) || !"demo".equals(c.getMetaData().getUserName())
                        || !c.getMetaData().getURL().startsWith("jdbc:postgresql://127.0.0.1:55439/secureher_demo")
                        || db.queryForObject("select count(*) from users",Integer.class)!=0)
                        throw new IllegalStateException("Requires fresh demo database");
                    db.execute("create temporary table national(data jsonb) on commit drop");
                    try {
                        db.update("insert into national values (?::jsonb)",Files.readString(Path.of("national.json")));
                    } catch (java.io.IOException e) { throw new IllegalStateException(e); }
                    ScriptUtils.executeSqlScript(c,new FileSystemResource("../../seed.sql"));
                    return null;
                });
                try {
                    images();
                } catch (Exception e) { throw new IllegalStateException(e); }
            });
            var cells=areas.activity(2375,9039).cells();
            for (int i=0;i<4;i++) {
                int lat=2373+i;
                String expected=List.of("UNKNOWN","GREEN","YELLOW","RED").get(i);
                if (cells.stream().noneMatch(c->c.latitudeCell()==lat && c.longitudeCell()==9039 && c.level().equals(expected)))
                    throw new IllegalStateException("Unexpected "+expected+" training cell");
            }
            snapshot();
            ready=true;
        };
    }

    private void snapshot() throws Exception {
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        var bundle = mapper.createObjectNode();
        for (String table : List.of("users", "settings", "responders", "responder_applications", "favorite_places",
                "emergency_profile", "identity_review", "trusted_contacts", "nearby_preferences", "nearby_presence",
                "alerts", "alert_responders", "alert_location", "nearby_broadcast", "nearby_notice",
                "incident_reports", "report_claims", "stored_media", "report_evidence", "responder_documents",
                "notifications")) {
            String json = db.queryForObject("select coalesce(jsonb_agg(to_jsonb(r)), '[]')::text from " + table + " r", String.class);
            bundle.set(table, mapper.readTree(json));
        }
        var images = bundle.putArray("generated_image");
        for (var item : bundle.path("stored_media")) {
            String id = item.path("id").asText();
            var file = Path.of("media", "DOCUMENT".equals(item.path("storage_scope").asText()) ? "documents" : "",
                    item.path("owner").asText(), id + ".png");
            images.addObject().put("media_id", id).put("content", "\\x" + HexFormat.of().formatHex(Files.readAllBytes(file)));
        }
        // Only fictional ID values are exported. The destination uses its own encryption key.
        for (String table : List.of("emergency_profile", "identity_review")) {
            boolean profile = table.equals("emergency_profile");
            String field = profile ? "nid_ciphertext" : "photo";
            for (var item : bundle.path(table)) {
                if (!item.hasNonNull(field)) continue;
                UUID owner = UUID.fromString(item.get(profile ? "user_id" : "version").asText());
                ((com.fasterxml.jackson.databind.node.ObjectNode)item).put(field, identity.open(owner,
                        HexFormat.of().parseHex(item.get(field).asText().substring(2))));
            }
        }
        mapper.writeValue(Path.of("snapshot.json").toFile(), bundle);
    }

    @GetMapping("/api/demo/ready")
    Map<String,Integer> ready() {
        if (!ready) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        var result=new LinkedHashMap<String,Integer>();
        for (String table:List.of("users","responders","trusted_contacts","favorite_places","incident_reports",
            "alerts","report_evidence","responder_documents","notifications"))
            result.put(table,db.queryForObject("select count(*) from "+table,Integer.class));
        return result;
    }

    @PostMapping("/api/demo/login/{id}")
    Map<String,String> login(@PathVariable("id") int id) {
        if (!ready || id<1 || id>938) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var person=people.findByEmail("person"+id+"@example.test").orElseThrow();
        return Map.of("token",tokens.generateToken(person),"name",person.getFullName());
    }

    @PutMapping("/api/simulation/auto/{enabled}")
    void automate(@PathVariable("enabled") boolean enabled, java.security.Principal principal) {
        UUID id=UUID.fromString(principal.getName());
        if(enabled) auto.add(id); else auto.remove(id);
    }

    @Scheduled(fixedDelay=4000)
    synchronized void simulate() {
        if (!ready) return;
        var now=LocalDateTime.now();
        for (UUID owner:auto) {
            var jobs=db.queryForList("""
                select r.alert_id,r.responder_id,r.status from alerts a join alert_responders r on r.alert_id=a.id
                where a.user_id=? and a.status in ('WAITING','ACTIVE') and a.client_request_id is not null
                and r.status in ('PENDING','ACCEPTED','EN_ROUTE','ARRIVED')
                order by case when r.status='PENDING' then 1 else 0 end,r.responder_id limit 1
                """,owner);
            if (jobs.isEmpty()) continue;
            var job=jobs.getFirst();
            UUID alert=(UUID)job.get("alert_id");
            if (steps.getOrDefault(alert,LocalDateTime.MIN).isAfter(now)) continue;
            String auth="Bearer "+tokens.generateToken(people.findById((UUID)job.get("responder_id")).orElseThrow());
            String state=(String)job.get("status");
            if (state.equals("PENDING")) responders.acceptAlert(Map.of("alertId",alert.toString()),auth);
            else {
                String next=switch(state){case "ACCEPTED"->"EN_ROUTE";case "EN_ROUTE"->"ARRIVED";default->"RESOLVED";};
                responders.updateAlertResponderStatus(Map.of("alertId",alert.toString(),"status",next),auth);
            }
            steps.put(alert,now.plusSeconds(10));
        }
    }

    @Scheduled(fixedDelay=300000,initialDelay=300000)
    void freshen() {
        if(!ready) return;
        db.update("update users set last_location_update=now() where role='RESPONDER' and current_latitude is not null");
        db.update("""
            insert into incident_reports(id,user_id,anonymous,latitude,longitude,created_at,updated_at,
                incident_time,address,description,incident_type,status,visibility)
            select gen_random_uuid(),id,false,23.808,90.368,now(),now(),now(),'Mirpur, Dhaka',
                'Training update · A pedestrian reported a blocked crossing.','other','submitted','public'
            from users where email='person90@example.test'
            """);
        inbox.accountUpdate(people.findByEmail("person1@example.test").orElseThrow().getId(),
            "reports","New training report","A simulated report was added in Mirpur.");
    }

    @GetMapping("/api/demo/search")
    List<Map<String,Object>> search(@RequestParam("q") String query) {
        return db.queryForList("""
            select distinct address as display_name,latitude as lat,longitude as lon from favorite_places
            where address ilike ? order by display_name limit 6
            ""","%"+query+"%");
    }

    // A local Valhalla fixture for UI exercises. These paths are never navigation advice.
    record Point(double lat, double lon) {}
    record PathRequest(List<Point> locations,String costing) {}

    @PostMapping("/api/demo/route")
    Map<String,Object> route(@RequestBody PathRequest input) {
        var start=input.locations.getFirst();
        var end=input.locations.getLast();
        int speed=switch(input.costing){case "auto"->24;case "bicycle"->12;default->5;};
        var bend=switch(speed){
            case 24 -> new Point(start.lat,end.lon);
            case 12 -> new Point(end.lat,start.lon);
            default -> new Point((start.lat+end.lat)/2,(start.lon+end.lon)/2);
        };
        StringBuilder shape=new StringBuilder();
        int lat=0,lon=0;
        Point previous=start;
        double length=0;
        for(Point point:List.of(start,bend,end)) {
            int y=(int)Math.round(point.lat*1e6),x=(int)Math.round(point.lon*1e6);
            encode(shape,y-lat);
            encode(shape,x-lon);
            lat=y;
            lon=x;
            length+=Math.hypot((point.lat-previous.lat)*111,(point.lon-previous.lon)*102);
            previous=point;
        }
        return Map.of("trip",Map.of("legs",List.of(Map.of("shape",shape.toString())),
            "summary",Map.of("length",length,"time",Math.round(length*3600/speed))));
    }

    private static void encode(StringBuilder shape,int delta) {
        int n=(delta<<1)^(delta>>31);
        while(n>=32) {
            shape.append((char)(95+(n&31)));
            n>>>=5;
        }
        shape.append((char)(63+n));
    }

    private void images() throws Exception {
        for (var row:db.queryForList("select * from people order by i")) {
            int i=(int)row.get("i");
            UUID owner=(UUID)row.get("id");
            String name=(String)row.get("full_name");
            String ref=draw(owner,"avatar",name,"");
            db.update("update users set profile_picture=? where id=?",ref,owner);
            if(i<=3) identitySample(i,owner,name);
            if((i>=4 && i<=18) || (i>182 && i==(int)row.get("base")+3)) {
                String badge=i==5?"SIM-999":"SIM-"+i;
                draw(owner,"document",name,badge+"|"+row.get("kind")+"|"+row.get("area")+" Training Unit");
            }
        }
        for (var row:db.queryForList("select * from incidents where n<=80 or (base>1 and ordinal<2) order by n")) {
            UUID owner=(UUID)row.get("owner");
            String ref=draw(owner,"incident","Observation "+row.get("n"),row.get("area")+" · "+row.get("district"));
            db.update("""
                insert into report_evidence(id,report_id,uploader_id,file_url,file_type,file_size,description,uploaded_at)
                select id,?,?,?,'image',size_bytes,'Simulated scene',? from stored_media where id=?::uuid
                """,row.get("id"),owner,ref,row.get("at_time"),ref.substring(11,47));
        }
    }

    private void identitySample(int i,UUID owner,String name) throws Exception {
        String number=String.format(Locale.ROOT,"%010d",i);
        UUID version=UUID.nameUUIDFromBytes(("training-id-"+i).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        db.update("update emergency_profile set nid_ciphertext=?,nid_suffix=? where user_id=?",
            identity.seal(owner,number),number.substring(6),owner);
        byte[] photo=null;
        if(i==2) {
            var card=new BufferedImage(800,400,BufferedImage.TYPE_INT_RGB);
            Graphics2D g=card.createGraphics();
            g.setColor(Color.WHITE);
            g.fillRect(0,0,800,400);
            g.setColor(new Color(0x352060));
            g.setFont(new Font("SansSerif",Font.BOLD,30));
            g.drawString("TRAINING SAMPLE / FICTIONAL",35,60);
            g.setFont(new Font("SansSerif",Font.PLAIN,28));
            g.drawString("Name: "+name,35,140);
            g.drawString("DOB: "+db.queryForObject("select date_of_birth from users where id=?",java.time.LocalDate.class,owner),35,202);
            g.drawString("NID: "+number,35,264);
            g.dispose();
            var bytes=new java.io.ByteArrayOutputStream();
            ImageIO.write(card,"png",bytes);
            photo=identity.seal(version,Base64.getEncoder().encodeToString(bytes.toByteArray()));
        }
        db.update("""
            insert into identity_review(user_id,version,status,photo,submitted_at,reviewed_by,reviewed_at)
            values(?,?,?,?,now()-interval '1 day',case when ?=2 then null else md5('person181')::uuid end,
                   case when ?=2 then null else now() end)
            """,owner,version,List.of("APPROVED","PENDING","DECLINED").get(i-1),photo,i,i);
    }

    private String draw(UUID owner,String kind,String title,String text) throws Exception {
        boolean avatar=kind.equals("avatar"),doc=kind.equals("document");
        UUID id=UUID.nameUUIDFromBytes((owner+kind+title).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        var image=new BufferedImage(avatar?128:800,avatar?128:400,BufferedImage.TYPE_INT_RGB);
        Graphics2D g=image.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
        g.setColor(new Color(0xf2ecff)); g.fillRect(0,0,800,400);
        Color purple=new Color(0x352060);
        Color accent=Color.getHSBColor(Math.floorMod(owner.hashCode(),360)/360f,0.55f,0.72f);
        if(avatar){
            g.setColor(accent);g.fillOval(8,84,112,112);
            g.setColor(purple);g.fillOval(25,10,78,86);
            g.setColor(new Color(0xeeb484));g.fillOval(33,30,62,66);
            g.setColor(purple);g.fillOval(49,57,5,6);g.fillOval(74,57,5,6);g.drawArc(55,68,18,11,180,180);
        } else {
            g.setColor(purple);g.fillRect(0,0,800,76);
            g.setColor(Color.WHITE);g.setFont(new Font("SansSerif",Font.BOLD,25));
            g.drawString(doc?"TRAINING CREDENTIAL   /   FICTIONAL":"GENERATED EVIDENCE   /   BANGLADESH",35,48);
            g.setColor(purple);g.setFont(new Font("SansSerif",Font.BOLD,36));g.drawString(doc?"Name: "+title:title,35,146);
            g.setFont(new Font("SansSerif",Font.PLAIN,24));if(doc){
                var lines=text.split("[|]");
                g.drawString("Badge: "+lines[0],35,192);
                g.drawString("Service: "+lines[1],35,237);
                g.drawString("Branch: "+lines[2],35,282);
            } else g.drawString(text,35,192);
            if(!doc) {
                for(int x=0;x<800;x+=80) {
                    g.setColor(accent);int h=40+Math.floorMod(id.hashCode()+x,66);g.fillRect(x,336-h,72,h);
                    g.setColor(Color.WHITE);g.fillRect(x+12,348-h,18,12);
                }
                g.setColor(purple);g.fillRect(0,336,800,64);
                g.setColor(Color.WHITE);for(int x=0;x<800;x+=80)g.fillRect(x,365,46,6);
            } else g.drawString("For practice only   /   No official validity",35,346);
        }
        g.dispose();
        Path path=Path.of("media",doc?"documents":"",owner.toString(),id+".png");
        Files.createDirectories(path.getParent());
        ImageIO.write(image,"png",path.toFile());
        db.update("""
            insert into stored_media(id,owner,content_type,extension,storage_backend,storage_scope,size_bytes)
            values(?,?,'image/png','png','local',?,?)
            """,id,owner,doc?"DOCUMENT":"EVIDENCE",Files.size(path));
        if(doc) db.update("insert into responder_documents(user_id,media_id) values(?,?)",owner,id);
        return "/api/media/"+id+".png";
    }
}
