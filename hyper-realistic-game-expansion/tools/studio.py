"""Run our own asset sources through the installed Blender MCP tool, locally.
Python 3.11, bpy 4.3.0, numpy 1.26.4, blender-mcp 1.9.1.
Usage: python tools/studio.py people islands wildlife
"""

import os, sys, asyncio
from pathlib import Path

os.environ.update(BLENDER_MCP_DISABLE_TELEMETRY="1", DISABLE_TELEMETRY="true")
import bpy
from blender_mcp import server
from blender_mcp.bundled import addon


class InProcessStudio:
    """Place headless bpy on the same main thread as the MCP add-on, no socket."""

    sock = True

    def __init__(self):
        self.engine = addon.BlenderMCPServer()

    def send_command(self, command, params=None):
        if command != "execute_code":
            raise ValueError(command)
        response = self.engine.execute_command(dict(type=command, params=params or {}))
        if response["status"] == "success":
            return response["result"]
        raise ValueError(response.get("message", "Blender command failed"))


async def run():
    addon.register()
    server._blender_connection = InProcessStudio()
    path = Path(__file__).parent
    print("Blender", bpy.app.version_string)
    try:
        for target in sys.argv[1:]:
            if target not in ["islands", "people", "wildlife"]:
                raise ValueError(target)
            files = ["form", target] + (
                ["port"] if target == "islands" else ["regalia"] if target == "people" else []
            )
            body = (
                "\n".join((path / (part + ".py")).read_text() for part in files) + f'\nexport("{target}")'
            )
            reply = await server.mcp.call_tool("execute_blender_code", {"code": body})
            report = reply[1]["result"]
            print("\n".join(s for s in report.splitlines() if "INFO:" not in s))
            if "Code executed successfully" not in report:
                raise RuntimeError("Asset export failed")
    finally:
        addon.unregister()


if __name__ == "__main__":
    asyncio.run(run())
    sys.stdout.flush()
    os._exit(0)
