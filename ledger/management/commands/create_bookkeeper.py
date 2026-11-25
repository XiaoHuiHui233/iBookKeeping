from getpass import getpass
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import IntegrityError


class Command(BaseCommand):
    help = "在服务器终端交互式创建普通记账用户"

    def add_arguments(self, parser):
        parser.add_argument("username")

    def handle(self, username, **options):
        User = get_user_model()
        user = User(username=username)
        password = getpass("新密码：")
        if password != getpass("再次输入："):
            raise CommandError("两次密码不一致")
        user.set_password(password)
        try:
            validate_password(password, user)
            user.full_clean()
            user.save(force_insert=True)
        except (ValidationError, IntegrityError) as exc:
            raise CommandError("用户创建失败：" + str(exc)) from exc
        self.stdout.write("已创建记账用户 " + username)
