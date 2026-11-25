package com.pulse.im;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.scheduling.annotation.EnableScheduling;

@org.springframework.context.annotation.Import(com.pulse.common.call.CallStateService.class)
@SpringBootApplication
@ConfigurationPropertiesScan
@EnableScheduling
public class PulseImApplication {
    public static void main(String[] args) {
        SpringApplication.run(PulseImApplication.class, args);
    }
}
