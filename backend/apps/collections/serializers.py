from decimal import Decimal
from rest_framework import serializers
from .models import DailyEntry, OtherIncome, OtherIncomeAuditLog


class DailyEntrySerializer(serializers.ModelSerializer):
    member_name = serializers.SerializerMethodField()
    member_no = serializers.SerializerMethodField()
    is_non_member = serializers.SerializerMethodField()
    description = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')
    recorded_by_name = serializers.SerializerMethodField()

    class Meta:
        model = DailyEntry
        fields = '__all__'
        read_only_fields = ['created_at', 'recorded_by']

    def get_member_name(self, obj):
        if obj.member:
            return obj.member.full_name
        if obj.chit_payment_id and obj.chit_payment and obj.chit_payment.enrollment:
            return obj.chit_payment.enrollment.non_member_name or 'Non-Member'
        if obj.curry_payment_id and obj.curry_payment and obj.curry_payment.participant:
            return obj.curry_payment.participant.participant_name or 'Non-Member'
        return ''

    def get_member_no(self, obj):
        if obj.member:
            return obj.member.member_no
        if obj.chit_payment_id and obj.chit_payment and obj.chit_payment.enrollment and not obj.chit_payment.enrollment.member_id:
            return 'Non-Member'
        if obj.curry_payment_id and obj.curry_payment and obj.curry_payment.participant and not obj.curry_payment.participant.member_id:
            return 'Non-Member'
        return ''

    def get_is_non_member(self, obj):
        if obj.member_id:
            return False
        if obj.chit_payment_id and obj.chit_payment and obj.chit_payment.enrollment and not obj.chit_payment.enrollment.member_id:
            return True
        if obj.curry_payment_id and obj.curry_payment and obj.curry_payment.participant and not obj.curry_payment.participant.member_id:
            return True
        return False

    def get_recorded_by_name(self, obj):
        if obj.recorded_by:
            return obj.recorded_by.get_full_name() or obj.recorded_by.username
        return None


class OtherIncomeAuditLogSerializer(serializers.ModelSerializer):
    changed_by_name = serializers.SerializerMethodField()

    class Meta:
        model = OtherIncomeAuditLog
        fields = ['id', 'action', 'previous_values', 'new_values', 'changed_by', 'changed_by_name', 'changed_at']

    def get_changed_by_name(self, obj):
        if obj.changed_by:
            return obj.changed_by.get_full_name() or obj.changed_by.username
        return None


class OtherIncomeSerializer(serializers.ModelSerializer):
    member_no = serializers.CharField(source='member.member_no', read_only=True, default='')
    member_full_name = serializers.CharField(source='member.full_name', read_only=True, default='')
    created_by_name = serializers.SerializerMethodField()
    voided_by_name = serializers.SerializerMethodField()
    audit_logs = OtherIncomeAuditLogSerializer(many=True, read_only=True)
    payer_name = serializers.CharField(required=False, allow_blank=True, default='')
    receipt_no = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')
    remarks = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')

    class Meta:
        model = OtherIncome
        fields = '__all__'
        read_only_fields = [
            'is_voided', 'void_reason', 'voided_at', 'voided_by',
            'created_by', 'created_at', 'updated_at',
        ]

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.get_full_name() or obj.created_by.username
        return None

    def get_voided_by_name(self, obj):
        if obj.voided_by:
            return obj.voided_by.get_full_name() or obj.voided_by.username
        return None

    def validate_amount(self, value):
        if value is None or Decimal(str(value)) <= Decimal('0.00'):
            raise serializers.ValidationError('Amount must be greater than zero.')
        return value

    def validate_description(self, value):
        if not value or not str(value).strip():
            raise serializers.ValidationError('Payment type / description is required.')
        return str(value).strip()

    def validate(self, attrs):
        payer_type = attrs.get('payer_type', self.instance.payer_type if self.instance else 'member')
        member = attrs.get('member', self.instance.member if self.instance else None)
        payer_name = attrs.get('payer_name', self.instance.payer_name if self.instance else '')

        if payer_type == 'member':
            if not member:
                raise serializers.ValidationError({'member': 'Please select a member.'})
            attrs['payer_name'] = member.full_name
        else:
            attrs['member'] = None
            if not payer_name or not str(payer_name).strip():
                raise serializers.ValidationError({'payer_name': 'Payer name is required for non-member entries.'})
            attrs['payer_name'] = str(payer_name).strip()

        if 'receipt_no' in attrs and attrs['receipt_no'] is None:
            attrs['receipt_no'] = ''
        if 'remarks' in attrs and attrs['remarks'] is None:
            attrs['remarks'] = ''

        return attrs
