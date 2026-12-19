"""저장·승인과 휴지통 이동 경합. Python 3과 로컬 Docker의 postgres:17 이미지 필요."""
from pathlib import Path
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]


def docker(*args, sql=""):
    return subprocess.run(["docker", *args], input=sql, encoding="utf-8",
                          capture_output=True, timeout=90)


def check(result):
    if result.returncode:
        raise RuntimeError(result.stderr[-1500:])
    return result.stdout.strip()


def test(container):
    cmd = ["exec", "-i", container, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres"]

    def query(sql):
        return check(docker(*cmd, sql=sql))

    for _ in range(60):
        if not docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres").returncode:
            break
        time.sleep(0.25)
    else:
        raise RuntimeError("격리 DB 기동 실패")

    files = [ROOT / "tests/db/supabase-shim.sql", *sorted((ROOT / "supabase/migrations").glob("*.sql"))]
    query("\n".join(f.read_text(encoding="utf-8") for f in files))
    user, ws, client, project, session = [uuid.uuid4() for _ in range(5)]
    login = f"""
      set role authenticated;
      set request.jwt.claim.sub = '{user}';
      set request.jwt.claims = '{{"sub":"{user}","session_id":"{session}"}}';
    """
    query(f"""
      insert into signup_allowlist(email) values ('race@example.test');
      insert into auth.users(id,email) values ('{user}','race@example.test');
      insert into auth.sessions(id,user_id) values ('{session}','{user}');
      insert into workspaces(id,owner_user_id,name) values ('{ws}','{user}','경합 시험');
      {login}
      insert into clients(id,workspace_id,name) values ('{client}','{ws}','합성 고객');
      insert into projects(id,workspace_id,client_id,kind,title)
        values ('{project}','{ws}','{client}','client','합성 자료');
    """)
    for review in (False, True):
        asset = uuid.uuid4()
        av = query(f"""
          insert into source_assets(id,workspace_id,project_id,kind,file_name,object_key,mime,bytes,upload_status)
            values ('{asset}','{ws}','{project}','file','x.png','{ws}/{asset}/original.png','image/png',10,'stored');
          {login}
          select public.create_ad_video_project('{project}','경합 시험');
        """)
        action = f"""select public.save_ad_video_stage('{av}',0,'draft','{{"asset_id":"{asset}"}}',0);"""
        if review:
            query(login + action)
            action = f"""select public.review_ad_video_stage(id,'approved',
                '{{"analysis_saved":true,"take_points_confirmed":true}}')
                from ad_video_stage_versions where ad_video_id='{av}' and stage=0;"""
        # 첫 연결에서 이동을 보류하고 둘째 연결이 잠금을 기다릴 때만 커밋한다.
        with subprocess.Popen(["docker", *cmd], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              encoding="utf-8") as mover:
            mover.stdin.write(login + f"begin; select public.trash_source_asset('{asset}');\n\\echo ready\n")
            mover.stdin.flush()
            if not any(line.strip() == "ready" for line in mover.stdout):
                raise RuntimeError("휴지통 이동 준비 실패")
            with subprocess.Popen(["docker", *cmd], stdin=subprocess.PIPE, stderr=subprocess.PIPE,
                                  encoding="utf-8") as writer:
                writer.stdin.write(login + "set application_name='p3_writer'; set statement_timeout='20s';\n" + action + "\n")
                writer.stdin.close()
                for _ in range(30):
                    if query("select count(*) from pg_stat_activity where application_name='p3_writer' and cardinality(pg_blocking_pids(pid))>0;") == "1":
                        break
                    if writer.poll() is not None:
                        raise RuntimeError(writer.stderr.read())
                    time.sleep(0.1)
                else:
                    raise RuntimeError("잠금 대기를 확인하지 못함")
                mover.communicate("commit;\n", timeout=10)
                if mover.returncode or writer.wait(timeout=10) != 3 or "ASSET_NOT_ALLOWED" not in writer.stderr.read():
                    raise RuntimeError("이동한 파일이 거절되지 않음")
        table = "ad_video_stage_reviews" if review else "ad_video_stage_versions"
        if query(f"select count(*) from {table} where ad_video_id='{av}';") != "0":
            raise RuntimeError("실패한 요청이 기록됨")
        print(("승인" if review else "저장") + " 경합 통과")


if __name__ == "__main__":
    cid = check(docker("run", "--rm", "-d", "--network", "none", "--pull=never",
                       "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:17"))
    try:
        test(cid)
    finally:
        check(docker("rm", "-f", cid))
