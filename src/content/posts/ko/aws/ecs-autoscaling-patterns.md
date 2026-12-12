---
title: ECS Autoscaling 패턴
description: Race condition 방지를 위한 마이그레이션 태스크 분리와 ECS 서비스 autoscaling 구현 가이드.
date: 2026-01-26T00:00:00.000Z
updated: '2026-12-13'
tags:
  - aws
  - ecs
  - autoscaling
  - infrastructure
category: aws
draft: false
lang: ko
source_lang: en
source_slug: ecs-autoscaling-patterns
source_updated: '2026-12-13'
translation_date: '2026-03-04'
references:
  - url: >-
      https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html
    title: Automatically scale your Amazon ECS service
    type: official
  - url: https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html
    title: Quotas and constraints for Amazon RDS (maximum database connections)
    type: official
  - url: >-
      https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-target-group-attributes.html
    title: Edit target group attributes for your Application Load Balancer
    type: official
---

컨테이너 entrypoint에서 데이터베이스 마이그레이션을 실행하면 ECS task 세 개가 동시에 시작될 때 같은 마이그레이션도 세 번 실행될 수 있어요. 마이그레이션을 별도 task로 분리하면 이후에 서비스 task가 몇 개 뜨든 배포할 때 한 번만 실행할 수 있어요.

## 마이그레이션 태스크 분리

### 문제

ECS가 scale out할 때 여러 컨테이너가 동시에 시작돼요. 각각이 데이터베이스 마이그레이션을 실행하면:

```text
Container 1: Running migration...
Container 2: Running migration... (충돌!)
Container 3: Running migration... (충돌!)
```

### 해결 방법

마이그레이션을 별도의 task definition으로 분리해서 서비스 scaling 전에 **한 번만** 실행해요.

```hcl
# 마이그레이션 태스크 - 한 번만 실행
resource "aws_ecs_task_definition" "migration" {
  family = "${var.project}-migration"
  container_definitions = jsonencode([{
    name    = "migration"
    image   = var.image
    command = ["npm", "run", "migration:run"]
  }])
}

# 서비스 태스크 - 여러 인스턴스로 실행
resource "aws_ecs_task_definition" "service" {
  family = "${var.project}-service"
  container_definitions = jsonencode([{
    name    = "api"
    image   = var.image
    command = ["npm", "run", "start:prod"]
  }])
}
```

### 배포 순서

```text
1. 마이그레이션 태스크 실행(단일 인스턴스, 완료 대기)
2. 서비스 task definition 업데이트
3. Autoscaling이 인스턴스 수를 관리하게 맡기기
```

## Target Tracking 정책

### 권장 설정

```hcl
resource "aws_appautoscaling_target" "ecs" {
  service_namespace  = "ecs"
  resource_id        = "service/${var.cluster}/${var.service}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = 1
  max_capacity       = 4
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "${var.project}-cpu-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 70  # CPU 목표 퍼센트
    scale_in_cooldown  = 300 # 5분(보수적)
    scale_out_cooldown = 60  # 1분(빠른 대응)

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

resource "aws_appautoscaling_policy" "memory" {
  name               = "${var.project}-memory-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 80  # 메모리 목표 퍼센트
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageMemoryUtilization"
    }
  }
}
```

### 이 값들을 선택한 이유

| 파라미터         | 값    | 이유                             |
| ---------------- | ----- | -------------------------------- |
| CPU 목표         | 70%   | 스파이크를 위한 여유 확보        |
| 메모리 목표      | 80%   | 메모리는 CPU보다 스파이크가 적음 |
| Scale-out 쿨다운 | 60초  | 부하에 빠르게 대응               |
| Scale-in 쿨다운  | 300초 | 플래핑 방지                      |
| 최소 용량        | 1     | 비용 최적화                      |
| 최대 용량        | 4     | 커넥션 제한 내 유지              |

## Connection Pool 계산

최대 용량을 정할 때 중요한 계산이에요:

```text
Max Connections = Max Tasks × Connections per Task
Connection ceiling = DB parameter group이 실제로 허용하는 값

예시(제 환경 기준):
- 4 tasks × 20 connections = 80 connections
- Connection ceiling = ~90-100
- 여유분 = 10-20 connections ✅
```

여기서 하나 정정할 게 있어요. 저는 이 90-100이라는 숫자를 `db.t4g.medium`의 한계인 것처럼 적어뒀는데, 사실이 아니에요. RDS는 `max_connections` 기본값을 인스턴스 메모리에서 계산해요. MySQL은 `{DBInstanceClassMemory/12582880}`, PostgreSQL은 `LEAST({DBInstanceClassMemory/9531392}, 5000)`이라서 4 GiB 클래스면 100이 아니라 수백 대가 나와요. 즉 90-100은 인스턴스 클래스의 특성이 아니라 제 환경에 설정돼 있던 ceiling이었어요.

그러니 제 숫자를 그대로 가져다 쓰지 말고 본인 parameter group을 확인하세요(MySQL이면 `SHOW GLOBAL VARIABLES LIKE 'max_connections'`). 숫자는 환경마다 달라도, 데이터베이스에서 거꾸로 계산해서 최대 용량을 정한다는 방법 자체는 그대로 유효해요.

## WebSocket 고려사항

### Graceful 처리

- 프론트엔드에서 scale 이벤트 중 재연결을 처리해야 해요
- Session affinity 불필요(stateless 설계). 이미 연결된 WebSocket은 upgrade를 받아준 target에 그대로 붙어 있고, 그 컨테이너가 사라지면 ALB가 재연결을 아무 healthy target으로 보내주면 돼요
- Scale-in 시 connection draining 필요. Target group의 deregistration delay는 [기본값이 300초](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-target-group-attributes.html#deregistration-delay)이고, ELB는 그 시간만큼 기다린 뒤에 deregistration을 끝내요. 가장 오래 걸리는 요청 기준으로 조정하세요

### WAF Allowlist

WAF에서 allowlist를 쓴다면 WebSocket으로 연결을 전환하기 전의 첫 HTTP 요청도 허용해야 해요. 이 예시에서는 그 요청이 `/socket.io`로 들어와요.

```hcl
# Socket.IO 경로 allowlist
byte_match_statement {
  search_string         = "/socket.io"
  positional_constraint = "STARTS_WITH"
  # ...
}
```

## 테스트 체크리스트

프로덕션 배포 전:

- [ ] CPU가 70%를 넘으면 태스크가 1개에서 2개 이상으로 늘어나는지 확인
- [ ] 태스크가 1개에서 최대 4개까지 늘어나는지 확인
- [ ] 부하가 줄면 태스크가 4개에서 1개로 줄어드는지 확인
- [ ] Connection pool이 제한 내에 유지되는지
- [ ] Scaling 이벤트 중 5XX 에러 없는지
- [ ] WebSocket 재연결이 작동하는지
- [ ] 마이그레이션이 여러 번 실행되지 않는지

## 핵심 교훈

1. **마이그레이션을 분리하세요.** 서비스 컨테이너 밖에서 마이그레이션을 실행하세요.
2. **축소 사이에 5분을 기다리세요.** 태스크 수가 자주 오르내리는 일을 줄일 수 있어요.
3. **DB 연결 한도를 먼저 확인하세요.** 그 한도로 최대 태스크 수를 계산하세요.
4. **트래픽이 적을 때 테스트하세요.** 롤백 명령도 준비하세요.
5. **CloudWatch에서 모니터링하세요.** 태스크 수가 최대치에 도달할 때 알림을 설정하세요.
