# Деплой production-сервера

Актуальная инструкция для auto-legenda.ru после перехода на PostgreSQL.
Она описывает безопасную схему с отдельной папкой релиза: действующий сайт не
перезаписывается до успешной сборки и проверки новой версии.

## Что сейчас работает на сервере

- Caddy принимает HTTPS-запросы на auto-legenda.ru и проксирует их на
  localhost:3000.
- Next.js запущен через PM2. Перед любым деплоем имя работающего процесса надо
  посмотреть в pm2 list; не полагаться на его числовой id.
- База данных и необходимые секреты находятся в окружении работающего
  процесса PM2. Файла .env в папке приложения может не быть.
- Ветка релиза: codex-migrate-from-supabase.
- Старые папки на сервере могут оставаться для отката. Не выполнять в них
  git pull, reset --hard или сборку без отдельного решения.

Не выводите DATABASE_URL, соли, ключи или полный результат pm2 env в терминал,
чат и логи. Пароли и секреты в этот файл не записываются.

## 1. Предварительная проверка

Подключитесь к серверу и убедитесь, что текущая версия жива:

~~~bash
pm2 list
ss -ltnp | grep ':3000'
curl -sS -o /dev/null -w 'локально: %{http_code}\n' http://127.0.0.1:3000
curl -sS -o /dev/null -w 'снаружи: %{http_code}\n' https://auto-legenda.ru
free -h
~~~

Запишите имя единственного работающего приложения из pm2 list в переменную.
Например, в релизе от 2026-10-21 это autoinstructor-release-check:

~~~bash
LIVE_APP=autoinstructor-release-check
APP_PID=$(pm2 pid "$LIVE_APP")
test -n "$APP_PID" && test -r "/proc/$APP_PID/environ" && echo 'Процесс найден'
~~~

Команда pm2 pid 1 на этом сервере может вернуть пустую строку. Используйте имя
процесса, а не числовой id.

## 2. Получить код и создать отдельный релиз

Не обновляйте действующую рабочую папку напрямую: её ветка может расходиться с
удалённой. Сначала получите ссылку на нужный коммит и создайте отдельный git
worktree.

~~~bash
SOURCE_DIR=/var/www/autoinstructor-calendar-postgres
RELEASE_ID=$(date +%Y%m%d-%H%M%S)
RELEASE_DIR="/var/www/autoinstructor-calendar-release-$RELEASE_ID"

git -C "$SOURCE_DIR" fetch --no-tags origin codex-migrate-from-supabase
git -C "$SOURCE_DIR" log -1 --oneline origin/codex-migrate-from-supabase
git -C "$SOURCE_DIR" worktree add --detach "$RELEASE_DIR" origin/codex-migrate-from-supabase
cd "$RELEASE_DIR"
git status --short
~~~

Перед продолжением проверьте, что получен ожидаемый коммит, а новая папка
пуста от локальных изменений.

## 3. Установить зависимости и собрать версию

На сервере около 2 ГБ оперативной памяти. Обычная сборка Turbopack может быть
убита ядром из-за нехватки памяти. Для production используйте именно эту
команду:

~~~bash
pnpm install --frozen-lockfile
NODE_OPTIONS='--max-old-space-size=512' pnpm exec next build --webpack
~~~

Успешная сборка выводит список маршрутов и завершается без ошибок. Не
запускайте параллельно вторую сборку или обновление системы.

## 4. Сделать и проверить резервную копию базы

Перед любыми миграциями возьмите резервную копию. Команда использует URL базы
из окружения уже работающего приложения и не печатает его:

~~~bash
APP_PID=$(pm2 pid "$LIVE_APP")
DATABASE_URL=$(tr '\0' '\n' < "/proc/$APP_PID/environ" | sed -n 's/^DATABASE_URL=//p')
test -n "$DATABASE_URL" || { echo 'DATABASE_URL не найден'; exit 1; }

BACKUP_FILE="/root/autoinstructor-before-release-$(date +%Y%m%d-%H%M%S).dump"
pg_dump --format=custom --file "$BACKUP_FILE" "$DATABASE_URL"
ls -lh "$BACKUP_FILE"
pg_restore --list "$BACKUP_FILE" | head -n 5
~~~

Не удаляйте последнюю проверенную резервную копию до того, как новая версия
будет вручную проверена.

## 5. Применить только новые миграции

В проекте нет автоматического журнала применённых файлов миграций. Поэтому
перед деплоем нужно выписать **только ещё не применённые** файлы из
db/migrations и выполнить их по одному. Не запускайте все миграции папки и
не повторяйте старые файлы без отдельной проверки: часть из них не рассчитана
на повторный запуск.

Пример для одного нового файла:

~~~bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0031_имя_миграции.sql
~~~

После миграций выполните запросы проверки, подготовленные вместе с изменением,
и только затем переходите к запуску новой версии.

### Уже применённый baseline на production

В релизе от 2026-10-21 были применены следующие файлы, их повторно не запускать:

- 0027_student_exam_result_status.sql;
- 0028_instructor_payout_rate_disabled_at.sql;
- 0029_correct_owner_exam_route_payouts.sql — исправил исторические выплаты
  за экзаменационные маршруты;
- 0030_link_prepaid_credits_to_packages.sql — добавил связь предоплаты с
  пакетом занятий.

Проверка после этого релиза дала: три новых столбца существуют, старых записей
о выплатах за экзаменационные маршруты не осталось, пять таких записей имеют
lesson_units = 2.

## 6. Приватно запустить новую версию на порту 3001

Этот этап не затрагивает посетителей: Caddy по-прежнему смотрит на порт 3000.
Новая проверочная копия получает только нужные переменные окружения от текущей
работающей версии.

~~~bash
CHECK_APP="autoinstructor-release-$RELEASE_ID"
APP_PID=$(pm2 pid "$LIVE_APP")

while IFS= read -r -d '' item; do
  case "$item" in
    APP_BACKEND=*|DATABASE_URL=*|APP_SESSION_SECRET=*|STUDENT_ACCESS_SALT=*|OLD_SALT=*|BOOKING_CODE_SALT=*|UPLOADS_DIR=*|UPLOADS_PUBLIC_PATH=*) export "$item" ;;
  esac
done < "/proc/$APP_PID/environ"

PORT=3001 HOSTNAME=127.0.0.1 pm2 start /usr/bin/pnpm --name "$CHECK_APP" --cwd "$RELEASE_DIR" -- start
sleep 3
ss -ltnp | grep -E ':3000|:3001'
curl -sS -o /dev/null -w 'новая главная: %{http_code}\n' http://127.0.0.1:3001
curl -sS -o /dev/null -w 'новые итоги: %{http_code}\n' http://127.0.0.1:3001/admin/reports
~~~

Ожидаемое поведение для закрытой страницы без cookie — 307 с переходом на
/login. Код 200 на главной и 307 на /admin/reports означают, что новая версия
запустилась правильно.

Не передавайте /proc/$APP_PID/environ через xargs в pm2 start: тогда
переменные могут стать аргументами Next.js, запуск упадёт, а секреты окажутся
в error-логе PM2.

## 7. Переключить сайт с возможностью отката

Сначала остановите старую версию, но не удаляйте её. Затем перенесите
проверочную копию на порт 3000:

~~~bash
pm2 stop "$LIVE_APP"
PORT=3000 HOSTNAME=127.0.0.1 pm2 restart "$CHECK_APP" --update-env
sleep 4
pm2 list
curl -sS -o /dev/null -w 'на сервере: %{http_code}\n' http://127.0.0.1:3000
curl -sS -o /dev/null -w 'снаружи: %{http_code}\n' https://auto-legenda.ru
~~~

Короткая недоступность сайта на несколько секунд в момент переключения
допустима. Оба запроса после него должны вернуть 200 (закрытые маршруты без
авторизации могут вернуть 307).

### Быстрый откат до финального закрепления

Если новая версия не работает, верните старую до удаления её записи PM2:

~~~bash
pm2 stop "$CHECK_APP"
pm2 start "$LIVE_APP"
curl -sS -o /dev/null -w 'сайт после отката: %{http_code}\n' https://auto-legenda.ru
~~~

После отката разберите проблему по локальным тестам и логам. Не вставляйте в
чат необработанный полный вывод логов, если запускался с ошибкой.

## 8. Ручная проверка и финальное закрепление

На настоящем сайте проверьте как минимум:

1. вход владельца-инструктора, расписание, карточку ученика и «Итоги»;
2. блок экзаменационных маршрутов;
3. руководитель → «Финансы» → «Инструкторы и выплаты»;
4. отчёты владельца и руководителя, включая выгрузку Excel, если изменение
   затрагивало отчёты.

До подтверждения проверки не создавайте на production тестовые оплаты,
учеников или занятия без необходимости.

После подтверждения удалите только остановленную старую запись PM2 и сохраните
новую конфигурацию для перезагрузки сервера:

~~~bash
pm2 delete "$LIVE_APP"
pm2 save
pm2 list
curl -sS -o /dev/null -w 'сайт после закрепления: %{http_code}\n' https://auto-legenda.ru
~~~

Старая папка исходников и файл резервной копии базы при этом не удаляются.

## Если сайт отвечает медленно

Сначала измерьте сервер, а не очищайте память или swap вручную:

~~~bash
for path in / /login /admin/reports /director/finances; do
  curl -sS -o /dev/null -w "$path → %{http_code}, %{time_total} сек\n" "http://127.0.0.1:3000$path"
done
free -h
vmstat 1 5
~~~

Признак реальной нехватки памяти — ненулевые si/so в vmstat или запись
OOM-killer в journalctl -k. Одно лишь заполненное значение Swap после сборки
не означает, что сайт сейчас медленный.

Для базовой проверки 502 используйте:

~~~bash
pm2 list
ss -ltnp | grep ':3000'
curl -sS -o /dev/null -w 'локально: %{http_code}\n' http://127.0.0.1:3000
curl -sS -o /dev/null -w 'снаружи: %{http_code}\n' https://auto-legenda.ru
~~~
