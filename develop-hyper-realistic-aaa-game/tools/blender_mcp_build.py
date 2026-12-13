"""Bake the art pack with Blender 4.2 LTS and blender-mcp 1.9.1, without a GUI."""
import asyncio
import os
from pathlib import Path
import sys

os.environ['BLENDER_MCP_DISABLE_TELEMETRY'] = '1'
import bpy
from blender_mcp import server
from blender_mcp.bundled import addon


class LocalBridge:
    # In background mode there is no window timer to pump Blender's commands.
    # Use the bundled add-on on the main thread, with no open network port.
    sock = None

    def __init__(self):
        self.sock = self
        self.addon = addon.BlenderMCPServer()

    def send_command(self, command, params=None):
        reply = self.addon.execute_command({'type': command, 'params': params or {}})
        if reply['status'] != 'success':
            raise RuntimeError(reply.get('message'))
        return reply['result']


async def main():
    addon.register()
    try:
        server._blender_connection = LocalBridge()
        source = '\n'.join(Path(path).read_text() for path in sys.argv[1:])
        response = await server.mcp.call_tool('execute_blender_code', {
            'code': source or 'print("Blender", bpy.app.version_string)',
        })
        print('\n'.join(line for line in response[1]['result'].splitlines() if '| INFO:' not in line))
        if 'Code executed successfully' not in str(response):
            raise SystemExit(1)
    finally:
        addon.unregister()


if __name__ == '__main__':
    asyncio.run(main())
    sys.stdout.flush()
    # Avoid glTF's background workers being torn down twice by the bpy wheel.
    os._exit(0)