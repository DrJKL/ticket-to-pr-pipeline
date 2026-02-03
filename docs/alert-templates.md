# Slack Alert Templates

This document contains Slack message templates for pipeline alerts. These templates use Slack's Block Kit format for rich formatting.

## Max Retries Exceeded

Triggered when a ticket reaches the maximum retry count and moves to the dead letter queue.

````json
{
  "blocks": [
    {
      "type": "header",
      "text": {
        "type": "plain_text",
        "text": "⚠️ Max Retries Exceeded",
        "emoji": true
      }
    },
    {
      "type": "section",
      "fields": [
        {
          "type": "mrkdwn",
          "text": "*Ticket ID:*\n`{{ ticketId }}`"
        },
        {
          "type": "mrkdwn",
          "text": "*Retry Count:*\n{{ retryCount }}/{{ maxRetries }}"
        },
        {
          "type": "mrkdwn",
          "text": "*Last Error:*\n{{ lastError }}"
        },
        {
          "type": "mrkdwn",
          "text": "*Failed At:*\n{{ failedAt }}"
        }
      ]
    },
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "*Last Attempt Details:*\n```{{ errorDetails }}```"
      }
    },
    {
      "type": "actions",
      "elements": [
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "View in Notion",
            "emoji": true
          },
          "url": "{{ notionUrl }}"
        },
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "View Logs",
            "emoji": true
          },
          "url": "{{ grafanaLogsUrl }}"
        },
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "Retry Manually",
            "emoji": true
          },
          "style": "primary",
          "url": "{{ retryUrl }}"
        }
      ]
    },
    {
      "type": "context",
      "elements": [
        {
          "type": "mrkdwn",
          "text": "Environment: `{{ environment }}` | Service: `{{ service }}`"
        }
      ]
    }
  ]
}
````

## High Error Rate

Triggered when the error rate exceeds the threshold for a sustained period.

```json
{
  "blocks": [
    {
      "type": "header",
      "text": {
        "type": "plain_text",
        "text": "🔴 High Error Rate Detected",
        "emoji": true
      }
    },
    {
      "type": "section",
      "fields": [
        {
          "type": "mrkdwn",
          "text": "*Service:*\n{{ service }}"
        },
        {
          "type": "mrkdwn",
          "text": "*Error Rate:*\n{{ errorRate }}% (threshold: {{ threshold }}%)"
        },
        {
          "type": "mrkdwn",
          "text": "*Time Window:*\n{{ timeWindow }}"
        },
        {
          "type": "mrkdwn",
          "text": "*Requests Affected:*\n{{ errorCount }}/{{ totalRequests }}"
        }
      ]
    },
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "*Top Errors:*\n{{ topErrors }}"
      }
    },
    {
      "type": "actions",
      "elements": [
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "View Dashboard",
            "emoji": true
          },
          "url": "{{ dashboardUrl }}"
        },
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "View Error Logs",
            "emoji": true
          },
          "url": "{{ errorLogsUrl }}"
        }
      ]
    },
    {
      "type": "context",
      "elements": [
        {
          "type": "mrkdwn",
          "text": "Alert triggered at {{ triggeredAt }} | Environment: `{{ environment }}`"
        }
      ]
    }
  ]
}
```

## Sync Queue Backlog

Triggered when the Notion sync queue depth exceeds the threshold.

```json
{
  "blocks": [
    {
      "type": "header",
      "text": {
        "type": "plain_text",
        "text": "📥 Sync Queue Backlog",
        "emoji": true
      }
    },
    {
      "type": "section",
      "fields": [
        {
          "type": "mrkdwn",
          "text": "*Queue Depth:*\n{{ queueDepth }} messages"
        },
        {
          "type": "mrkdwn",
          "text": "*Threshold:*\n{{ threshold }} messages"
        },
        {
          "type": "mrkdwn",
          "text": "*Oldest Message:*\n{{ oldestMessageAge }}"
        },
        {
          "type": "mrkdwn",
          "text": "*Processing Rate:*\n{{ processingRate }}/min"
        }
      ]
    },
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "*Estimated Clear Time:*\n{{ estimatedClearTime }}"
      }
    },
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "*Possible Causes:*\n• Notion API rate limiting\n• notion-sync service degraded\n• High ticket creation volume"
      }
    },
    {
      "type": "actions",
      "elements": [
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "View Queue Dashboard",
            "emoji": true
          },
          "url": "{{ queueDashboardUrl }}"
        },
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "View Service Logs",
            "emoji": true
          },
          "url": "{{ serviceLogsUrl }}"
        }
      ]
    },
    {
      "type": "context",
      "elements": [
        {
          "type": "mrkdwn",
          "text": "Subscription: `{{ subscriptionName }}` | Environment: `{{ environment }}`"
        }
      ]
    }
  ]
}
```

## Database Connection Issues

Triggered when database connectivity is degraded or failing.

````json
{
  "blocks": [
    {
      "type": "header",
      "text": {
        "type": "plain_text",
        "text": "🔴 Database Connection Issues",
        "emoji": true
      }
    },
    {
      "type": "section",
      "fields": [
        {
          "type": "mrkdwn",
          "text": "*Status:*\n{{ status }}"
        },
        {
          "type": "mrkdwn",
          "text": "*Affected Services:*\n{{ affectedServices }}"
        },
        {
          "type": "mrkdwn",
          "text": "*Connection Pool:*\n{{ activeConnections }}/{{ maxConnections }}"
        },
        {
          "type": "mrkdwn",
          "text": "*Error Count:*\n{{ errorCount }} in last {{ timeWindow }}"
        }
      ]
    },
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "*Last Error:*\n```{{ lastError }}```"
      }
    },
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": "*Immediate Actions:*\n1. Check Cloud SQL instance status\n2. Verify network connectivity\n3. Check connection pool exhaustion\n4. Review recent deployments"
      }
    },
    {
      "type": "actions",
      "elements": [
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "Cloud SQL Console",
            "emoji": true
          },
          "url": "{{ cloudSqlConsoleUrl }}"
        },
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "View DB Dashboard",
            "emoji": true
          },
          "url": "{{ dbDashboardUrl }}"
        },
        {
          "type": "button",
          "text": {
            "type": "plain_text",
            "text": "Runbook",
            "emoji": true
          },
          "style": "primary",
          "url": "{{ runbookUrl }}"
        }
      ]
    },
    {
      "type": "context",
      "elements": [
        {
          "type": "mrkdwn",
          "text": "Instance: `{{ instanceName }}` | Environment: `{{ environment }}` | Triggered: {{ triggeredAt }}"
        }
      ]
    }
  ]
}
````

## Alert Configuration

### Grafana Alerting Configuration

Example Grafana alert rule configuration for these templates:

```yaml
# grafana/alerting/rules.yaml
groups:
  - name: pipeline-alerts
    folder: Pipeline
    interval: 1m
    rules:
      - uid: max-retries-exceeded
        title: Max Retries Exceeded
        condition: A
        data:
          - refId: A
            relativeTimeRange:
              from: 300
              to: 0
            model:
              expr: |
                count by (ticket_id) (
                  {service="retry-worker"} |= "max retries exceeded"
                ) > 0
        for: 0m
        annotations:
          summary: Ticket {{ $labels.ticket_id }} exceeded max retries
        labels:
          severity: warning

      - uid: high-error-rate
        title: High Error Rate
        condition: A
        data:
          - refId: A
            model:
              expr: |
                sum(rate({service=~"api-gateway|notion-sync"} |= "error" [5m])) /
                sum(rate({service=~"api-gateway|notion-sync"} [5m])) > 0.05
        for: 5m
        annotations:
          summary: Error rate above 5% for {{ $labels.service }}
        labels:
          severity: critical
```

### Slack Webhook Configuration

Configure the Slack webhook in Grafana Contact Points:

1. Navigate to Alerting → Contact points
2. Create new contact point with Slack integration
3. Set webhook URL from Slack Incoming Webhooks
4. Configure message template using the templates above

### Template Variables

| Variable               | Description                | Source        |
| ---------------------- | -------------------------- | ------------- |
| `{{ ticketId }}`       | Ticket identifier          | Log label     |
| `{{ environment }}`    | dev/prod                   | Alert label   |
| `{{ service }}`        | Service name               | Log label     |
| `{{ grafanaLogsUrl }}` | Deep link to filtered logs | Generated     |
| `{{ dashboardUrl }}`   | Link to relevant dashboard | Static config |
| `{{ triggeredAt }}`    | Alert trigger timestamp    | Grafana       |
