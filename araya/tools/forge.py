"""Export Araya's original meshes. Requires bpy 4.3, blender-mcp 1.8.8 and numpy 1.26."""
import asyncio
import os
import sys
from pathlib import Path

os.environ['DISABLE_TELEMETRY'] = 'true'
from blender_mcp import server
from blender_mcp.bundled import addon


class LocalBlender:
    # Background bpy has no UI timer loop. Keep both ends of the MCP tool
    # on Blender's main thread rather than waiting on the addon's UI socket.
    sock = True

    def __init__(self):
        self.addon = addon.BlenderMCPServer()

    def send_command(self, command_type, params=None):
        response = self.addon.execute_command({'type': command_type, 'params': params or {}})
        if response['status'] != 'success':
            raise RuntimeError(response['message'])
        return response['result']


async def build():
    addon.register()
    server._blender_connection = LocalBlender()
    try:
        root = Path(__file__).parent
        code = '\n'.join((root / file).read_text() for file in ['mesh.py', 'people.py', 'harbor.py'])
        code += '\nbake_scene()'
        _, result = await server.mcp.call_tool('execute_blender_code', {'code': code})
        print(result['result'])
        if 'Code executed successfully' not in result['result']:
            raise RuntimeError('Blender did not export the scene')
    finally:
        addon.unregister()


if __name__ == '__main__':
    asyncio.run(build())
    # bpy's glTF extension and CPython can unload in the wrong order on Linux.
    sys.stdout.flush()
    os._exit(0)