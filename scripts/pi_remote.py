#!/usr/bin/env python3
"""Run commands on the Pi over SSH (password auth).

Credentials come from the environment, never from this file:
  PI_HOST (default 192.168.2.5), PI_USER (default nabd), PI_PASSWORD (required)

Usage:
  python scripts/pi_remote.py "docker ps"
  python scripts/pi_remote.py --sudo "systemctl restart elmohtady-kiosk"
  python scripts/pi_remote.py --put local_path remote_path
"""
import argparse
import os
import sys

import paramiko


def connect():
    password = os.environ.get("PI_PASSWORD")
    if not password:
        sys.exit("Set PI_PASSWORD in the environment")
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(
        os.environ.get("PI_HOST", "192.168.2.5"),
        username=os.environ.get("PI_USER", "nabd"),
        password=password,
        timeout=25,
        allow_agent=False,
        look_for_keys=False,
    )
    return client, password


def run(client, password, cmd, sudo=False, timeout=900):
    if sudo:
        cmd = f"echo {password!r} | sudo -S -p '' bash -lc {cmd!r}"
    _in, out, _err = client.exec_command(cmd, get_pty=True, timeout=timeout)
    for raw in iter(out.readline, ""):
        line = raw.rstrip("\n")
        if password in line:
            continue
        sys.stdout.write(line.encode("ascii", "replace").decode("ascii") + "\n")
        sys.stdout.flush()
    return out.channel.recv_exit_status()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sudo", action="store_true")
    parser.add_argument("--put", nargs=2, metavar=("LOCAL", "REMOTE"))
    parser.add_argument("command", nargs="?")
    args = parser.parse_args()

    client, password = connect()
    try:
        if args.put:
            sftp = client.open_sftp()
            sftp.put(args.put[0], args.put[1])
            sftp.close()
            print(f"uploaded {args.put[0]} -> {args.put[1]}")
        if args.command:
            sys.exit(run(client, password, args.command, sudo=args.sudo))
    finally:
        client.close()


if __name__ == "__main__":
    main()
