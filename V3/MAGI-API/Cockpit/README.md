# MAGI Brain Cockpit V3

Cockpit は `V3/MAGI-API` から配信される管理画面です。通常は単独起動不要です。

```sh
cd V3/MAGI-API
npm start
```

```text
http://localhost:3000/
```

## 表示内容

- MELCHIOR-1 / BALTHASAR-2 / CASPER-3 の思考状態
- 単一 LM Studio backend のリソース状況
- token usage / recent topics / API history
- API tester

V3 では 3 台の MAGI host ではなく、1 台の LM Studio backend を共有します。そのため CPU/GPU/RAM は同一 host の値を各人格パネルに反映します。

## Standalone mode

API server とは別に Cockpit だけを配信したい場合:

```sh
cd V3/MAGI-API/Cockpit
cp .env.example .env
npm install
npm start
```

既定値:

```ini
BRAIN_API_URL=http://localhost:3000
PORT=3001
```
