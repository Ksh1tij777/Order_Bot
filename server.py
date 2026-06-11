# server.py — Order Replicator local relay server
#
# Run once, leave the terminal open while trading:
#   python server.py
#
# Requires:
#   pip install flask flask-cors
#
# All traffic stays on 127.0.0.1 — nothing leaves the machine.

from flask import Flask, request, jsonify
from flask_cors import CORS
from storage import *

import time

app = Flask(__name__)
CORS(app)  # needed so Chrome extension pages can fetch localhost


storage = create_storage()

# # In-memory store — resets if you restart the server (that's fine)
# latest_order = {}    # { id, fields, targets, sourceProfileId, submit }
# profiles     = {}    # profileId → { profileId, title, url, lastSeen }

# PROFILE_TTL_MS = 30_000   # drop profiles not seen within 30 seconds


def _prune_profiles():
    now   = int(time.time() * 1000)
    stale = [pid for pid, p in profiles.items()
             if now - p.get('lastSeen', 0) > PROFILE_TTL_MS]
    for pid in stale:
        del profiles[pid]


# ------------------------------------------------------------------
# Profile registration
# ------------------------------------------------------------------

@app.route('/ping', methods=['POST'])
def ping():
    """
    content.js calls this on load and every 10 s to stay registered.
    """

    data = request.get_json(silent=True) or {}

    pid = data.get('profileId')

    if pid:
        profile = {
            'profileId': pid,
            'title': data.get('title', ''),
            'url': data.get('url', ''),
            'lastSeen': int(time.time() * 1000),
        }

        storage.set_profile(profile)

    return jsonify({
        'ok': True,
        'profiles': storage.get_profiles()
    })


@app.route('/profiles', methods=['GET'])
def get_profiles():
    """
    popup.js calls this (read-only) to list all connected profiles.
    """

    return jsonify(storage.get_profiles())


# ------------------------------------------------------------------
# Order relay
# ------------------------------------------------------------------

@app.route('/order', methods=['POST'])
def post_order():
    """
    Source profile posts an order here.
    """

    data = request.get_json(silent=True) or {}

    if not data.get('id'):
        data['id'] = int(time.time() * 1000)

    storage.set_order(data)

    return jsonify({
        'ok': True,
        'id': data['id']
    })


@app.route('/order', methods=['GET'])
def get_order():
    """
    Target profiles poll this every 600 ms.
    """

    return jsonify(storage.get_order())




@app.route('/health', methods=['GET'])
def health():
    return jsonify({
        'ok': True,
        'storage': storage.__class__.__name__
    })


# ------------------------------------------------------------------
# Entry point
# ------------------------------------------------------------------

if __name__ == '__main__':
    print('=' * 52)
    print('  Order Replicator — relay server')
    print('  Listening on http://127.0.0.1:5000')
    print(f'  Storage Backend: {storage.__class__.__name__}')
    print('  Keep this window open while trading.')
    print('=' * 52)

    app.run(
        host='127.0.0.1',
        port=5000,
        debug=False
    )
