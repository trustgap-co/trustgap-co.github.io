#!/usr/bin/env python3
"""Writes gtm/trustgap-gtm-container.json: GA4 set up inside Google Tag Manager, ready to import.

GTM → Admin → Import container → choose the file → Existing workspace → Merge → Rename conflicting
→ Confirm, then Submit → Publish. Run this again whenever new events or parameters are added to the
website (python3 tools/gtm_container.py) and import the new file the same way.

How the website talks to GTM (docs/assets/js/analytics.js):
  - Each event is pushed as {event: <name>, tg_event: <name>, tg: {<parameters>}}, after {tg: null} so
    parameters never leak from one event into the next.
  - The trigger fires on every named event except GTM's own (gtm.js, gtm.dom, gtm.load, gtm.click...),
    so event names don't need listing here. (Trigger conditions compare against plain text, so a
    variable such as {{Event}} can't be used on the right-hand side of a condition.)
  - visitor_type and connection are pushed once per page, sent to GA4 as user properties.
"""
import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / 'docs/assets/js'
OUT = ROOT / 'gtm/trustgap-gtm-container.json'
SITE_INFO = (JS / 'site-info.js').read_text(encoding='utf-8')

MEASUREMENT_ID = 'G-XPCY6S38PQ'  # the GA4 web stream for trustgap.co
GTM_ID = re.search(r"gtmId:\s*'(GTM-[A-Z0-9]+)'", SITE_INFO).group(1)

# Every parameter name the website sends with an event (found in the code), so each becomes a GA4
# event parameter. Item fields live inside `items` and go with it.
ITEM_FIELDS = {'item_id', 'item_name', 'item_category', 'item_price', 'price', 'quantity'}
EXTRA = {'link_url', 'seller_identity_verified', 'debug_mode', 'items'}
params = set(EXTRA)
for f in JS.rglob('*.js'):
    src = f.read_text(encoding='utf-8')
    for m in re.finditer(r"(?:track|trackThenGo|send)\(\s*[^,]+,\s*\{(.*?)\}\s*[,)]", src, re.S):
        body = '{' + m.group(1) + '}'
        params.update(re.findall(r"[{,\s]([a-z_][a-z_0-9]*)\s*:", body))
        params.update(re.findall(r"[{,]\s*([a-z_][a-z_0-9]*)\s*(?=[,}])", body))
    # Parameters set inside analytics.js's automatic events (clicks, scroll, web vitals, errors).
    if f.name == 'analytics.js':
        for m in re.finditer(r"track\([^;]*?\{([^}]*)\}", src, re.S):
            params.update(re.findall(r"\b([a-z_][a-z_0-9]*)\s*:", m.group(1)))
# Words the scan picks up that aren't parameters (event-listener options, text inside strings).
NOT_PARAMS = {'once', 'passive', 'capture', 'buffered', 'only', 'running', 'at', 'early', 'id', 'tel'}
params = sorted(p for p in params - ITEM_FIELDS if not p.startswith('_') and p not in NOT_PARAMS)

T = lambda key, value: {'type': 'TEMPLATE', 'key': key, 'value': value}
MAP = lambda *pairs: {'type': 'MAP', 'map': [T(k, v) for k, v in pairs]}
ids = iter(range(10, 10_000))

variables = []
def dlv(name, path):
    variables.append({
        'accountId': '0', 'containerId': '0', 'variableId': str(next(ids)), 'name': name, 'type': 'v',
        'parameter': [{'type': 'INTEGER', 'key': 'dataLayerVersion', 'value': '2'},
                      {'type': 'BOOLEAN', 'key': 'setDefaultValue', 'value': 'false'}, T('name', path)],
    })
    return '{{' + name + '}}'

visitor = dlv('TG - visitor_type', 'visitor_type')
connection = dlv('TG - connection', 'connection')
param_refs = [(p, dlv(f'TG param - {p}', f'tg.{p}')) for p in params]

TRIGGER_ID = str(next(ids))
trigger = {
    'accountId': '0', 'containerId': '0', 'triggerId': TRIGGER_ID, 'name': 'TrustGap website events',
    'type': 'CUSTOM_EVENT',
    'customEventFilter': [{'type': 'MATCH_REGEX', 'parameter': [T('arg0', '{{_event}}'), T('arg1', '.*')]}],
    'filter': [{'type': 'MATCH_REGEX', 'parameter': [
        T('arg0', '{{_event}}'), T('arg1', r'^gtm\.'), {'type': 'BOOLEAN', 'key': 'negate', 'value': 'true'}]}],
}
ALL_PAGES = '2147479553'

tags = [
    {
        'accountId': '0', 'containerId': '0', 'tagId': str(next(ids)), 'name': 'GA4 - Google tag',
        'type': 'googtag', 'firingTriggerId': [ALL_PAGES], 'tagFiringOption': 'ONCE_PER_EVENT',
        'parameter': [
            T('tagId', MEASUREMENT_ID),
            {'type': 'LIST', 'key': 'configSettingsTable', 'list': [MAP(('parameter', 'send_page_view'), ('parameterValue', 'true'))]},
        ],
    },
    {
        'accountId': '0', 'containerId': '0', 'tagId': str(next(ids)), 'name': 'GA4 - website events',
        'type': 'gaawe', 'firingTriggerId': [TRIGGER_ID], 'tagFiringOption': 'ONCE_PER_EVENT',
        'parameter': [
            T('eventName', '{{Event}}'),
            T('measurementIdOverride', MEASUREMENT_ID),
            {'type': 'BOOLEAN', 'key': 'sendEcommerceData', 'value': 'false'},
            {'type': 'LIST', 'key': 'eventSettingsTable',
             'list': [MAP(('parameter', p), ('parameterValue', ref)) for p, ref in param_refs]},
            {'type': 'LIST', 'key': 'userProperties',
             'list': [MAP(('name', 'visitor_type'), ('value', visitor)), MAP(('name', 'connection'), ('value', connection))]},
        ],
    },
]

container = {
    'exportFormatVersion': 2,
    'exportTime': datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S'),
    'containerVersion': {
        'path': 'accounts/0/containers/0/versions/0', 'accountId': '0', 'containerId': '0', 'containerVersionId': '0',
        'container': {'path': 'accounts/0/containers/0', 'accountId': '0', 'containerId': '0', 'name': 'TrustGap',
                      'publicId': GTM_ID, 'usageContext': ['WEB']},
        'tag': tags, 'trigger': [trigger], 'variable': variables,
        'builtInVariable': [{'accountId': '0', 'containerId': '0', 'type': 'EVENT', 'name': 'Event'}],
    },
}
OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps(container, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(f'{OUT.relative_to(ROOT)}: GA4 {MEASUREMENT_ID} in {GTM_ID}, {len(params)} event parameters')
