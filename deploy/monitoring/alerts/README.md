# Alerts in Monium

Two rules: [node-cpu-high.yaml](node-cpu-high.yaml) and
[http-5xx-rate.yaml](http-5xx-rate.yaml). The files are descriptions, nothing
applies them: the Terraform provider has no alert resource.

1. <https://monium.yandex.cloud>, project `folder__<folder id>`, **Алерты и SLO
   -> Алерты**.
2. **Создать -> Канал уведомления**: name `antifraud-team-email`, method email,
   recipients from the team. A recipient needs the role `monium.viewer` on the
   folder and an email address in the notification settings of the console.
3. **Создать алерт -> Пользовательский**, once per file:

| Field in Monium | From the file |
|---|---|
| Название, Описание | `name`, `description` |
| Запрос (text mode) | `query`, with the real folder and load balancer IDs |
| Функция агрегации, Окно вычисления | `evaluation` |
| Warning, Alarm | `thresholds` |
| Политика отсутствия данных | `no_data` |
| Уведомления | `notification` |

4. **Проверить результат**, then **Создать**.
