package com.pulse.api;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@org.springframework.context.annotation.Import(com.pulse.common.call.CallStateService.class)
@SpringBootApplication
@ConfigurationPropertiesScan
@MapperScan("com.pulse.api.mapper")
public class PulseApiApplication {
    public static void main(String[] args) {
        SpringApplication.run(PulseApiApplication.class, args);
    }
}
