"""
Serializers for the activities app.
"""

from decimal import Decimal
from rest_framework import serializers
from .models import (
    ActivityLog, CommunityPost, CommunityAttachment,
    DistrictActivity, Committee, DistrictScheme, DistrictTransaction
)


class ActivityLogSerializer(serializers.ModelSerializer):
    performed_by_name = serializers.SerializerMethodField()
    member_name = serializers.SerializerMethodField()
    activity_type_display = serializers.CharField(source='get_activity_type_display', read_only=True)

    class Meta:
        model = ActivityLog
        fields = '__all__'
        read_only_fields = ['timestamp']

    def get_performed_by_name(self, obj):
        if obj.performed_by:
            return obj.performed_by.get_full_name() or obj.performed_by.username
        return 'System'

    def get_member_name(self, obj):
        if obj.member:
            return obj.member.full_name
        return None


class CommunityAttachmentSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = CommunityAttachment
        fields = ['id', 'filename', 'file_type', 'url', 'uploaded_at']

    def get_url(self, obj):
        request = self.context.get('request')
        if obj.file and request:
            return request.build_absolute_uri(obj.file.url)
        return None


class CommitteeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Committee
        fields = '__all__'


class CommunityPostSerializer(serializers.ModelSerializer):
    attachments = CommunityAttachmentSerializer(many=True, read_only=True)
    created_by_name = serializers.SerializerMethodField()
    post_type_display = serializers.CharField(source='get_post_type_display', read_only=True)
    committee_name = serializers.CharField(source='committee.name', read_only=True)

    class Meta:
        model = CommunityPost
        fields = '__all__'
        read_only_fields = ['created_at', 'updated_at', 'created_by']

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.get_full_name() or obj.created_by.username
        return 'Staff'


class DistrictActivitySerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    activity_type_display = serializers.CharField(source='get_activity_type_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = DistrictActivity
        fields = '__all__'
        read_only_fields = ['created_at', 'updated_at', 'created_by']

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.get_full_name() or obj.created_by.username
        return 'Staff'


class DistrictSchemeSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = DistrictScheme
        fields = '__all__'
        read_only_fields = ['created_at', 'updated_at', 'created_by']

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.get_full_name() or obj.created_by.username
        return 'Staff'


class DistrictTransactionSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    member_no = serializers.CharField(source='member.member_no', read_only=True, default='')
    member_full_name = serializers.CharField(source='member.full_name', read_only=True, default='')
    scheme_name = serializers.CharField(source='district_scheme.name', read_only=True, default='')
    party_name = serializers.CharField(required=False, allow_blank=True, default='')
    description = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')
    receipt_no = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')
    remarks = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='')

    class Meta:
        model = DistrictTransaction
        fields = '__all__'
        read_only_fields = ['created_at', 'updated_at', 'created_by']

    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.get_full_name() or obj.created_by.username
        return 'Staff'

    def validate_amount(self, value):
        if value is None or Decimal(str(value)) <= Decimal('0.00'):
            raise serializers.ValidationError('Amount must be greater than zero.')
        return value

    def validate_heading(self, value):
        if not value or not str(value).strip():
            raise serializers.ValidationError('Heading (source / destination) is required.')
        return str(value).strip()

    def validate(self, attrs):
        payer_type = attrs.get('payer_type', self.instance.payer_type if self.instance else 'other')
        member = attrs.get('member', self.instance.member if self.instance else None)
        party_name = attrs.get('party_name', self.instance.party_name if self.instance else '')

        if payer_type == 'member':
            if not member:
                raise serializers.ValidationError({'member': 'Please select a member.'})
            attrs['party_name'] = member.full_name
        elif payer_type == 'non_member':
            attrs['member'] = None
            if not party_name or not str(party_name).strip():
                raise serializers.ValidationError({'party_name': 'Name is required for non-member entries.'})
            attrs['party_name'] = str(party_name).strip()
        else:
            attrs['member'] = None
            attrs['party_name'] = str(party_name or '').strip()

        for text_field in ('description', 'receipt_no', 'remarks'):
            if text_field in attrs and attrs[text_field] is None:
                attrs[text_field] = ''

        return attrs
