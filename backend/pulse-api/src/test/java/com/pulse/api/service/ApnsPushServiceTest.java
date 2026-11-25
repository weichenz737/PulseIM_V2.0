package com.pulse.api.service;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import java.nio.file.*;
import java.security.*;
import java.security.spec.ECGenParameterSpec;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
class ApnsPushServiceTest {
    private void field(Object target,String name,Object value)throws Exception {
        var field=target.getClass().getDeclaredField(name);field.setAccessible(true);field.set(target,value);
    }
    @Test void disabledPushNeverQueriesDevicesOrSendsRequests() {
        var service=new ApnsPushService(new JdbcTemplate(){
            @Override public List<Map<String,Object>> queryForList(String sql){throw new AssertionError("Disabled push accessed devices");}
        },new ObjectMapper());
        assertFalse(service.configured());service.deliver();
    }
    @Test void tokenRequiresValidDeviceAndHexFormat() {
        var service=new ApnsPushService(null,new ObjectMapper());
        assertThrows(RuntimeException.class,()->service.register(1L,null,Map.of("token","bad")));
        assertThrows(RuntimeException.class,()->service.register(1L,"device",Map.of("token","not-a-device-token")));
    }
    @Test void providerJwtUsesRawEs256SignatureAndIsReusedUntilRefresh() throws Exception {
        var generator=KeyPairGenerator.getInstance("EC");generator.initialize(new ECGenParameterSpec("secp256r1"));
        var keys=generator.generateKeyPair();Path key=Files.createTempFile("pulse-apns-test-", ".p8");
        try {
            Files.writeString(key,"-----BEGIN PRIVATE KEY-----\n"+Base64.getEncoder().encodeToString(keys.getPrivate().getEncoded())+"\n-----END PRIVATE KEY-----\n");
            var json=new ObjectMapper();var service=new ApnsPushService(null,json);
            field(service,"enabled",true);field(service,"teamId","TEAM123");field(service,"keyId","KEY123");field(service,"keyPath",key.toString());
            assertTrue(service.configured());
            var method=ApnsPushService.class.getDeclaredMethod("jwt");method.setAccessible(true);
            String jwt=(String)method.invoke(service);assertEquals(jwt,method.invoke(service));
            String[] pieces=jwt.split("\\.");var decoder=Base64.getUrlDecoder();
            assertEquals("ES256",json.readTree(decoder.decode(pieces[0])).get("alg").asText());
            assertEquals("KEY123",json.readTree(decoder.decode(pieces[0])).get("kid").asText());
            assertEquals("TEAM123",json.readTree(decoder.decode(pieces[1])).get("iss").asText());
            assertEquals(64,decoder.decode(pieces[2]).length);
            var signature=Signature.getInstance("SHA256withECDSAinP1363Format");signature.initVerify(keys.getPublic());signature.update((pieces[0]+"."+pieces[1]).getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            assertTrue(signature.verify(decoder.decode(pieces[2])));
        }finally{Files.deleteIfExists(key);}
    }
}
